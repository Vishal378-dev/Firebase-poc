const express = require('express');
const app = express();
app.use(express.json());

const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

const serviceAccount = require('./serviceAccountKey.json');
initializeApp({ credential: cert(serviceAccount) });
const db = getFirestore();

const JWT_SECRET = process.env.JWT_SECRET || 'change-this-secret-in-production';
const JWT_EXPIRES_IN = '15m';
const REFRESH_EXPIRES_DAYS = 30;

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

async function writeAuditLog({ eventType, actorType, actorId, applicationId, targetType, targetId, metadata, ip }) {
  await db.collection('audit_log').add({
    event_type: eventType,
    actor_type: actorType,
    actor_id: actorId || null,
    application_id: applicationId || null,
    target_type: targetType || null,
    target_id: targetId || null,
    metadata: metadata || null,
    ip: ip || null,
    created_at: FieldValue.serverTimestamp(),
  });
}

async function verifyJWT(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authorization header with Bearer token required' });
  }
  try {
    const decoded = jwt.verify(auth.slice(7), JWT_SECRET);
    if (decoded.user_id) {
      const userDoc = await db.collection('users').doc(decoded.user_id).get();
      if (!userDoc.exists || userDoc.data().perm_version !== decoded.perm_version) {
        return res.status(401).json({ error: 'Token has been revoked. Please log in again.' });
      }
    }
    req.user = decoded;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

async function verifyClientCredentials(req, res, next) {
  const { client_id, client_secret } = req.body;
  if (!client_id || !client_secret) {
    return res.status(401).json({ error: 'client_id and client_secret are required' });
  }
  try {
    const snap = await db.collection('application_credentials')
      .where('client_id', '==', client_id)
      .where('status', '==', 'active')
      .get();
    if (snap.empty) return res.status(401).json({ error: 'Invalid credentials' });

    const credDoc = snap.docs[0];
    const cred = credDoc.data();

    if (cred.expires_at && cred.expires_at.toDate() < new Date()) {
      return res.status(401).json({ error: 'Credentials expired' });
    }

    const valid = await bcrypt.compare(client_secret, cred.client_secret_hash);
    if (!valid) return res.status(401).json({ error: 'Invalid credentials' });

    const appDoc = await db.collection('applications').doc(cred.application_id).get();
    if (!appDoc.exists || appDoc.data().status !== 'active') {
      return res.status(403).json({ error: 'Application is suspended or revoked' });
    }

    await credDoc.ref.update({ last_used_at: FieldValue.serverTimestamp() });

    req.credential = { id: credDoc.id, ...cred };
    req.application = { id: appDoc.id, ...appDoc.data() };
    next();
  } catch (error) {
    console.error('Error verifying client credentials:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
}

async function assertSameApplication(callerAppId, targetUserId, res) {
  const snap = await db.collection('user_applications')
    .where('user_id', '==', targetUserId).get();
  if (snap.empty) {
    res.status(404).json({ error: 'User not found' });
    return false;
  }
  if (snap.docs[0].data().application_id !== callerAppId) {
    res.status(403).json({ error: 'You can only manage users within your own application' });
    return false;
  }
  return true;
}

app.get('/', (req, res) => res.json({ status: 'ok', service: 'DigiCatalog IAM' }));

app.post('/api/auth/register', async (req, res) => {
  const { name, email, password, phone, application_id } = req.body;

  if (!name || !email || !password || !application_id) {
    return res.status(400).json({ error: 'name, email, password, and application_id are required' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  try {
    const appDoc = await db.collection('applications').doc(application_id).get();
    if (!appDoc.exists || appDoc.data().status !== 'active') {
      return res.status(400).json({ error: 'Invalid or inactive application' });
    }

    const emailNorm = email.toLowerCase();
    const existing = await db.collection('users').where('email_normalized', '==', emailNorm).get();
    if (!existing.empty) {
      return res.status(409).json({ error: 'Email already registered' });
    }

    const password_hash = await bcrypt.hash(password, 12);

    const userRef = await db.collection('users').add({
      name,
      email,
      email_normalized: emailNorm,
      phone: phone || null,
      password_hash,
      status: 'active',
      perm_version: '1.0',
      created_at: FieldValue.serverTimestamp(),
      deleted_at: null,
    });

    await db.collection('user_applications').add({
      user_id: userRef.id,
      application_id,
      created_at: FieldValue.serverTimestamp(),
    });

    const minimalSnap = await db.collection('roles').where('is_default', '==', true).get();
    if (!minimalSnap.empty) {
      const minimalRole = minimalSnap.docs[0];
      await db.collection('user_roles').add({
        user_id: userRef.id,
        role_id: minimalRole.id,
        scope_type: 'application',
        scope_id: null,
        granted_by: null,
        granted_at: FieldValue.serverTimestamp(),
      });
    }

    await writeAuditLog({
      eventType: 'user.registered',
      actorType: 'user',
      actorId: userRef.id,
      applicationId: application_id,
      targetType: 'user',
      targetId: userRef.id,
      ip: req.ip,
    });

    res.status(201).json({ message: 'User registered successfully', userId: userRef.id });
  } catch (error) {
    console.error('Error registering user:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  try {
    const emailNorm = email.toLowerCase();
    const userSnap = await db.collection('users').where('email_normalized', '==', emailNorm).get();

    if (userSnap.empty) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const userDoc = userSnap.docs[0];
    const user = userDoc.data();

    if (user.status !== 'active' || user.deleted_at) {
      return res.status(403).json({ error: 'Account is not active' });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ error: 'Invalid email or password' });

    const appSnap = await db.collection('user_applications').where('user_id', '==', userDoc.id).get();
    if (appSnap.empty) return res.status(400).json({ error: 'User not linked to any application' });
    const application_id = appSnap.docs[0].data().application_id;

    const rolesSnap = await db.collection('user_roles').where('user_id', '==', userDoc.id).get();
    const roleNames = [];
    for (const d of rolesSnap.docs) {
      const roleDoc = await db.collection('roles').doc(d.data().role_id).get();
      if (roleDoc.exists) roleNames.push(roleDoc.data().name);
    }

    const accessToken = jwt.sign(
      { user_id: userDoc.id, application_id, roles: roleNames, perm_version: user.perm_version },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    const rawRefresh = crypto.randomBytes(40).toString('hex');
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + REFRESH_EXPIRES_DAYS);

    await db.collection('refresh_tokens').add({
      user_id: userDoc.id,
      application_id,
      token_hash: sha256(rawRefresh),
      family_id: crypto.randomUUID(),
      issued_at: FieldValue.serverTimestamp(),
      expires_at: expiresAt,
      revoked_at: null,
      user_agent: req.headers['user-agent'] || null,
      ip: req.ip,
    });

    await writeAuditLog({
      eventType: 'token.issued',
      actorType: 'user',
      actorId: userDoc.id,
      applicationId: application_id,
      ip: req.ip,
    });

    res.json({
      access_token: accessToken,
      refresh_token: rawRefresh,
      token_type: 'Bearer',
      expires_in: 900,
    });
  } catch (error) {
    console.error('Error during login:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/auth/refresh', async (req, res) => {
  const { refresh_token } = req.body;
  if (!refresh_token) return res.status(400).json({ error: 'refresh_token is required' });

  try {
    const snap = await db.collection('refresh_tokens').where('token_hash', '==', sha256(refresh_token)).get();
    if (snap.empty) return res.status(401).json({ error: 'Invalid refresh token' });

    const tokenDoc = snap.docs[0];
    const token = tokenDoc.data();

    if (token.revoked_at) {
      const familySnap = await db.collection('refresh_tokens').where('family_id', '==', token.family_id).get();
      const batch = db.batch();
      familySnap.docs.forEach(d => batch.update(d.ref, { revoked_at: FieldValue.serverTimestamp() }));
      await batch.commit();
      await writeAuditLog({ eventType: 'token.refresh_reuse_detected', actorType: 'user', actorId: token.user_id, applicationId: token.application_id, ip: req.ip });
      return res.status(401).json({ error: 'Refresh token reuse detected. All sessions revoked.' });
    }

    if (token.expires_at.toDate() < new Date()) {
      return res.status(401).json({ error: 'Refresh token expired' });
    }

    await tokenDoc.ref.update({ revoked_at: FieldValue.serverTimestamp() });

    const userDoc = await db.collection('users').doc(token.user_id).get();
    const user = userDoc.data();
    if (user.status !== 'active' || user.deleted_at) {
      return res.status(403).json({ error: 'Account is not active' });
    }

    const rolesSnap = await db.collection('user_roles').where('user_id', '==', userDoc.id).get();
    const roleNames = [];
    for (const d of rolesSnap.docs) {
      const roleDoc = await db.collection('roles').doc(d.data().role_id).get();
      if (roleDoc.exists) roleNames.push(roleDoc.data().name);
    }

    const accessToken = jwt.sign(
      { user_id: userDoc.id, application_id: token.application_id, roles: roleNames, perm_version: user.perm_version },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    const rawRefresh = crypto.randomBytes(40).toString('hex');
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + REFRESH_EXPIRES_DAYS);

    await db.collection('refresh_tokens').add({
      user_id: userDoc.id,
      application_id: token.application_id,
      token_hash: sha256(rawRefresh),
      family_id: token.family_id,
      issued_at: FieldValue.serverTimestamp(),
      expires_at: expiresAt,
      revoked_at: null,
      user_agent: req.headers['user-agent'] || null,
      ip: req.ip,
    });

    res.json({ access_token: accessToken, refresh_token: rawRefresh, token_type: 'Bearer', expires_in: 900 });
  } catch (error) {
    console.error('Error refreshing token:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/auth/logout', async (req, res) => {
  const { refresh_token } = req.body;
  if (!refresh_token) return res.status(400).json({ error: 'refresh_token is required' });

  try {
    const snap = await db.collection('refresh_tokens').where('token_hash', '==', sha256(refresh_token)).get();
    if (!snap.empty) {
      await snap.docs[0].ref.update({ revoked_at: FieldValue.serverTimestamp() });
    }
    res.json({ message: 'Logged out successfully' });
  } catch (error) {
    console.error('Error during logout:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/auth/forgot-password', async (req, res) => {
  res.json({ message: 'If that email exists, a reset link has been sent' });

  const { email } = req.body;
  if (!email) return;

  try {
    const snap = await db.collection('users')
      .where('email_normalized', '==', email.toLowerCase())
      .where('status', '==', 'active')
      .get();
    if (snap.empty) return;

    const userDoc = snap.docs[0];
    if (!userDoc.data().password_hash) return;

    const priorSnap = await db.collection('password_reset_tokens')
      .where('user_id', '==', userDoc.id)
      .where('used_at', '==', null)
      .get();
    const batch = db.batch();
    priorSnap.docs.forEach(d => batch.update(d.ref, { expires_at: new Date() }));
    await batch.commit();

    const rawToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

    await db.collection('password_reset_tokens').add({
      user_id: userDoc.id,
      token_hash: sha256(rawToken),
      expires_at: expiresAt,
      used_at: null,
      created_at: FieldValue.serverTimestamp(),
      requested_ip: req.ip,
    });

    console.log(`[DEV] Password reset token for ${email}: ${rawToken}`);
    await writeAuditLog({ eventType: 'password.reset_requested', actorType: 'user', actorId: userDoc.id, ip: req.ip });
  } catch (error) {
    console.error('Error in forgot-password:', error);
  }
});

app.post('/api/auth/reset-password', async (req, res) => {
  const { token, new_password } = req.body;
  if (!token || !new_password) {
    return res.status(400).json({ error: 'token and new_password are required' });
  }
  if (new_password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  try {
    const snap = await db.collection('password_reset_tokens')
      .where('token_hash', '==', sha256(token))
      .where('used_at', '==', null)
      .get();

    if (snap.empty) return res.status(400).json({ error: 'Invalid or expired reset token' });

    const tokenDoc = snap.docs[0];
    const tokenData = tokenDoc.data();

    if (tokenData.expires_at.toDate() < new Date()) {
      return res.status(400).json({ error: 'Reset token has expired' });
    }

    const password_hash = await bcrypt.hash(new_password, 12);

    await tokenDoc.ref.update({ used_at: FieldValue.serverTimestamp() });
    await db.collection('users').doc(tokenData.user_id).update({ password_hash });

    const refreshSnap = await db.collection('refresh_tokens')
      .where('user_id', '==', tokenData.user_id)
      .where('revoked_at', '==', null)
      .get();
    const batch = db.batch();
    refreshSnap.docs.forEach(d => batch.update(d.ref, { revoked_at: FieldValue.serverTimestamp() }));
    await batch.commit();

    await writeAuditLog({ eventType: 'password.reset_completed', actorType: 'user', actorId: tokenData.user_id, ip: req.ip });

    res.json({ message: 'Password reset successfully. Please log in again.' });
  } catch (error) {
    console.error('Error resetting password:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/applications', async (req, res) => {
  const { name, slug, description } = req.body;
  if (!name || !slug) return res.status(400).json({ error: 'name and slug are required' });

  try {
    const [nameSnap, slugSnap] = await Promise.all([
      db.collection('applications').where('name', '==', name).get(),
      db.collection('applications').where('slug', '==', slug).get(),
    ]);
    if (!nameSnap.empty) return res.status(409).json({ error: 'Application name already exists' });
    if (!slugSnap.empty) return res.status(409).json({ error: 'Application slug already exists' });

    await db.collection('applications').doc(slug).set({
      name,
      slug,
      description: description || null,
      status: 'active',
      created_by: req.user?.user_id || null,
      created_at: FieldValue.serverTimestamp(),
      updated_at: FieldValue.serverTimestamp(),
      deleted_at: null,
    });
    const docRef = { id: slug };

    await writeAuditLog({ eventType: 'app.registered', actorType: 'system', actorId: req.user?.user_id || null, applicationId: docRef.id, targetType: 'application', targetId: docRef.id, ip: req.ip });

    res.status(201).json({ message: 'Application registered', applicationId: docRef.id });
  } catch (error) {
    console.error('Error creating application:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/applications', verifyJWT, async (req, res) => {
  try {
    const snap = await db.collection('applications').where('deleted_at', '==', null).get();
    res.json(snap.docs.map(d => ({ id: d.id, ...d.data() })));
  } catch (error) {
    console.error('Error fetching applications:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/applications/:id', verifyJWT, async (req, res) => {
  try {
    const doc = await db.collection('applications').doc(req.params.id).get();
    if (!doc.exists || doc.data().deleted_at) return res.status(404).json({ error: 'Application not found' });
    res.json({ id: doc.id, ...doc.data() });
  } catch (error) {
    console.error('Error fetching application:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.put('/api/applications/:id', verifyJWT, async (req, res) => {
  const { name, description, status } = req.body;
  try {
    const ref = db.collection('applications').doc(req.params.id);
    const doc = await ref.get();
    if (!doc.exists || doc.data().deleted_at) return res.status(404).json({ error: 'Application not found' });

    const updates = { updated_at: FieldValue.serverTimestamp() };
    if (name !== undefined) updates.name = name;
    if (description !== undefined) updates.description = description;
    if (status !== undefined) updates.status = status;

    await ref.update(updates);
    res.json({ message: 'Application updated' });
  } catch (error) {
    console.error('Error updating application:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.delete('/api/applications/:id', verifyJWT, async (req, res) => {
  try {
    const ref = db.collection('applications').doc(req.params.id);
    const doc = await ref.get();
    if (!doc.exists || doc.data().deleted_at) return res.status(404).json({ error: 'Application not found' });
    await ref.update({ deleted_at: FieldValue.serverTimestamp(), status: 'revoked', updated_at: FieldValue.serverTimestamp() });
    res.json({ message: 'Application deleted' });
  } catch (error) {
    console.error('Error deleting application:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/applications/:id/credentials', verifyJWT, async (req, res) => {
  const { label, expires_at } = req.body;
  try {
    const appDoc = await db.collection('applications').doc(req.params.id).get();
    if (!appDoc.exists || appDoc.data().deleted_at) return res.status(404).json({ error: 'Application not found' });

    const clientId = crypto.randomBytes(20).toString('hex');
    const rawSecret = crypto.randomBytes(32).toString('hex');
    const secretHash = await bcrypt.hash(rawSecret, 12);

    const docRef = await db.collection('application_credentials').add({
      application_id: req.params.id,
      client_id: clientId,
      client_secret_hash: secretHash,
      label: label || null,
      status: 'active',
      created_by: req.user.user_id,
      created_at: FieldValue.serverTimestamp(),
      last_used_at: null,
      expires_at: expires_at ? new Date(expires_at) : null,
      revoked_at: null,
    });

    await writeAuditLog({ eventType: 'credential.issued', actorType: 'user', actorId: req.user.user_id, applicationId: req.params.id, targetType: 'credential', targetId: docRef.id, ip: req.ip });

    res.status(201).json({
      message: 'Credentials issued. Store the client_secret — it will not be shown again.',
      credential_id: docRef.id,
      client_id: clientId,
      client_secret: rawSecret,
    });
  } catch (error) {
    console.error('Error issuing credentials:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/applications/:id/credentials', verifyJWT, async (req, res) => {
  try {
    const snap = await db.collection('application_credentials').where('application_id', '==', req.params.id).get();
    res.json(snap.docs.map(d => {
      const { client_secret_hash, ...safe } = d.data();
      return { id: d.id, ...safe };
    }));
  } catch (error) {
    console.error('Error fetching credentials:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.delete('/api/applications/:id/credentials/:credId', verifyJWT, async (req, res) => {
  try {
    const ref = db.collection('application_credentials').doc(req.params.credId);
    const doc = await ref.get();
    if (!doc.exists || doc.data().application_id !== req.params.id) {
      return res.status(404).json({ error: 'Credential not found' });
    }
    await ref.update({ status: 'revoked', revoked_at: FieldValue.serverTimestamp() });
    await writeAuditLog({ eventType: 'credential.revoked', actorType: 'user', actorId: req.user.user_id, applicationId: req.params.id, targetType: 'credential', targetId: req.params.credId, ip: req.ip });
    res.json({ message: 'Credential revoked' });
  } catch (error) {
    console.error('Error revoking credential:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/auth/token', async (req, res) => {
  const { client_id, client_secret, grant_type } = req.body;

  if (grant_type !== 'client_credentials') {
    return res.status(400).json({ error: 'grant_type must be client_credentials' });
  }
  if (!client_id || !client_secret) {
    return res.status(401).json({ error: 'client_id and client_secret are required' });
  }

  try {
    const snap = await db.collection('application_credentials')
      .where('client_id', '==', client_id)
      .where('status', '==', 'active')
      .get();

    if (snap.empty) return res.status(401).json({ error: 'Invalid credentials' });

    const credDoc = snap.docs[0];
    const cred = credDoc.data();

    if (cred.expires_at && cred.expires_at.toDate() < new Date()) {
      return res.status(401).json({ error: 'Credentials expired' });
    }

    const valid = await bcrypt.compare(client_secret, cred.client_secret_hash);
    if (!valid) return res.status(401).json({ error: 'Invalid credentials' });

    const appDoc = await db.collection('applications').doc(cred.application_id).get();
    if (!appDoc.exists || appDoc.data().status !== 'active') {
      return res.status(403).json({ error: 'Application is not active' });
    }

    await credDoc.ref.update({ last_used_at: FieldValue.serverTimestamp() });

    let adminInfo = {};
    if (cred.created_by) {
      const adminDoc = await db.collection('users').doc(cred.created_by).get();
      if (adminDoc.exists) {
        const admin = adminDoc.data();
        adminInfo = {
          admin_user_id: adminDoc.id,
          admin_name: admin.name,
          admin_email: admin.email,
        };
      }
    }

    const token = jwt.sign(
      { type: 'application', application_id: cred.application_id, client_id, label: cred.label || null, ...adminInfo },
      JWT_SECRET,
      { expiresIn: '1h' }
    );

    res.json({ access_token: token, token_type: 'Bearer', expires_in: 3600 });
  } catch (error) {
    console.error('Error issuing app token:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/roles', verifyJWT, async (req, res) => {
  const { name, scope, authority_level, is_default, is_assignable_on_register, description } = req.body;
  if (!name || !scope) return res.status(400).json({ error: 'name and scope are required' });

  try {
    const existing = await db.collection('roles').where('name', '==', name).get();
    if (!existing.empty) return res.status(409).json({ error: 'Role with this name already exists' });

    const docRef = await db.collection('roles').add({
      name,
      scope,
      authority_level: authority_level ?? 0,
      is_default: is_default ?? false,
      is_assignable_on_register: is_assignable_on_register ?? false,
      description: description || null,
      created_at: FieldValue.serverTimestamp(),
    });

    res.status(201).json({ message: 'Role created', roleId: docRef.id });
  } catch (error) {
    console.error('Error creating role:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/roles', async (req, res) => {
  try {
    const snap = await db.collection('roles').get();
    res.json(snap.docs.map(d => ({ id: d.id, ...d.data() })));
  } catch (error) {
    console.error('Error fetching roles:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/roles/:id', async (req, res) => {
  try {
    const doc = await db.collection('roles').doc(req.params.id).get();
    if (!doc.exists) return res.status(404).json({ error: 'Role not found' });
    res.json({ id: doc.id, ...doc.data() });
  } catch (error) {
    console.error('Error fetching role:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.put('/api/roles/:id', verifyJWT, async (req, res) => {
  const { name, scope, authority_level, description } = req.body;
  try {
    const ref = db.collection('roles').doc(req.params.id);
    const doc = await ref.get();
    if (!doc.exists) return res.status(404).json({ error: 'Role not found' });

    const updates = { updated_at: FieldValue.serverTimestamp() };
    if (name !== undefined) updates.name = name;
    if (scope !== undefined) updates.scope = scope;
    if (authority_level !== undefined) updates.authority_level = authority_level;
    if (description !== undefined) updates.description = description;

    await ref.update(updates);
    res.json({ message: 'Role updated' });
  } catch (error) {
    console.error('Error updating role:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.delete('/api/roles/:id', verifyJWT, async (req, res) => {
  try {
    const ref = db.collection('roles').doc(req.params.id);
    const doc = await ref.get();
    if (!doc.exists) return res.status(404).json({ error: 'Role not found' });
    await ref.delete();
    res.json({ message: 'Role deleted' });
  } catch (error) {
    console.error('Error deleting role:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/roles/:roleId/permissions', verifyJWT, async (req, res) => {
  const { permission, resource, action, description } = req.body;
  if (!permission || !resource || !action) {
    return res.status(400).json({ error: 'permission, resource, and action are required' });
  }

  try {
    const roleDoc = await db.collection('roles').doc(req.params.roleId).get();
    if (!roleDoc.exists) return res.status(404).json({ error: 'Role not found' });

    const existing = await db.collection('permissions')
      .where('role_id', '==', req.params.roleId)
      .where('permission', '==', permission)
      .get();
    if (!existing.empty) return res.status(409).json({ error: 'Permission already exists on this role' });

    const docRef = await db.collection('permissions').add({
      role_id: req.params.roleId,
      permission,
      resource,
      action,
      description: description || null,
    });

    res.status(201).json({ message: 'Permission added', permissionId: docRef.id });
  } catch (error) {
    console.error('Error adding permission:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/roles/:roleId/permissions', async (req, res) => {
  try {
    const snap = await db.collection('permissions').where('role_id', '==', req.params.roleId).get();
    res.json(snap.docs.map(d => ({ id: d.id, ...d.data() })));
  } catch (error) {
    console.error('Error fetching permissions:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.delete('/api/roles/:roleId/permissions/:permId', verifyJWT, async (req, res) => {
  try {
    const ref = db.collection('permissions').doc(req.params.permId);
    const doc = await ref.get();
    if (!doc.exists || doc.data().role_id !== req.params.roleId) {
      return res.status(404).json({ error: 'Permission not found' });
    }
    await ref.delete();
    res.json({ message: 'Permission removed' });
  } catch (error) {
    console.error('Error removing permission:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/users/:userId/revoke-tokens', verifyJWT, async (req, res) => {
  try {
    if (!await assertSameApplication(req.user.application_id, req.params.userId, res)) return;

    const userRef = db.collection('users').doc(req.params.userId);
    const userDoc = await userRef.get();
    if (!userDoc.exists || userDoc.data().deleted_at) {
      return res.status(404).json({ error: 'User not found' });
    }

    const currentVersion = parseFloat(userDoc.data().perm_version || '1.0');
    const newVersion = (currentVersion + 0.1).toFixed(1);
    await userRef.update({ perm_version: newVersion });

    const refreshSnap = await db.collection('refresh_tokens')
      .where('user_id', '==', req.params.userId)
      .where('revoked_at', '==', null)
      .get();
    const batch = db.batch();
    refreshSnap.docs.forEach(d => batch.update(d.ref, { revoked_at: FieldValue.serverTimestamp() }));
    await batch.commit();

    await writeAuditLog({
      eventType: 'token.revoked_all',
      actorType: 'user',
      actorId: req.user.user_id,
      targetType: 'user',
      targetId: req.params.userId,
      ip: req.ip,
    });

    res.json({
      message: 'All tokens revoked. User must log in again.',
      refresh_tokens_revoked: refreshSnap.size,
    });
  } catch (error) {
    console.error('Error revoking tokens:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/users', verifyJWT, async (req, res) => {
  try {
    const appUsersSnap = await db.collection('user_applications')
      .where('application_id', '==', req.user.application_id).get();

    const users = await Promise.all(
      appUsersSnap.docs.map(async d => {
        const userDoc = await db.collection('users').doc(d.data().user_id).get();
        if (!userDoc.exists || userDoc.data().deleted_at) return null;
        const { password_hash, ...safe } = userDoc.data();
        return { id: userDoc.id, ...safe };
      })
    );

    res.json(users.filter(Boolean));
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/users/:userId/roles', verifyJWT, async (req, res) => {
  const { role_id, scope_type, scope_id } = req.body;
  if (!role_id || !scope_type) return res.status(400).json({ error: 'role_id and scope_type are required' });

  try {
    if (!await assertSameApplication(req.user.application_id, req.params.userId, res)) return;

    const roleDoc = await db.collection('roles').doc(role_id).get();
    if (!roleDoc.exists) return res.status(404).json({ error: 'Role not found' });
    const role = roleDoc.data();

    if (scope_type !== role.scope) {
      return res.status(400).json({ error: `scope_type must be '${role.scope}' for role '${role.name}'` });
    }
    if (['brand', 'seller'].includes(scope_type) && !scope_id) {
      return res.status(400).json({ error: 'scope_id is required for brand/seller scope' });
    }
    if (['platform', 'application'].includes(scope_type) && scope_id) {
      return res.status(400).json({ error: 'scope_id must be null for platform/application scope' });
    }

    const dupSnap = await db.collection('user_roles')
      .where('user_id', '==', req.params.userId)
      .where('role_id', '==', role_id)
      .where('scope_type', '==', scope_type)
      .get();
    const isDup = dupSnap.docs.some(d => (scope_id ? d.data().scope_id === scope_id : d.data().scope_id === null));
    if (isDup) return res.status(409).json({ error: 'User already has this role grant' });

    const docRef = await db.collection('user_roles').add({
      user_id: req.params.userId,
      role_id,
      scope_type,
      scope_id: scope_id || null,
      granted_by: req.user.user_id,
      granted_at: FieldValue.serverTimestamp(),
    });

    res.status(201).json({ message: 'Role granted', grantId: docRef.id });
  } catch (error) {
    console.error('Error granting role:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/users/:userId/roles', verifyJWT, async (req, res) => {
  try {
    if (!await assertSameApplication(req.user.application_id, req.params.userId, res)) return;

    const snap = await db.collection('user_roles').where('user_id', '==', req.params.userId).get();
    const grants = [];
    for (const doc of snap.docs) {
      const grant = { id: doc.id, ...doc.data() };
      const roleDoc = await db.collection('roles').doc(grant.role_id).get();
      if (roleDoc.exists) grant.role = { id: roleDoc.id, ...roleDoc.data() };
      grants.push(grant);
    }
    res.json(grants);
  } catch (error) {
    console.error('Error fetching user roles:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.delete('/api/users/:userId/roles/:grantId', verifyJWT, async (req, res) => {
  try {
    if (!await assertSameApplication(req.user.application_id, req.params.userId, res)) return;

    const ref = db.collection('user_roles').doc(req.params.grantId);
    const doc = await ref.get();
    if (!doc.exists || doc.data().user_id !== req.params.userId) {
      return res.status(404).json({ error: 'Role grant not found' });
    }
    await ref.delete();
    res.json({ message: 'Role revoked' });
  } catch (error) {
    console.error('Error revoking role:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/role-upgrade-requests', verifyJWT, async (req, res) => {
  const { requested_role_id, scope_type, scope_id, reason } = req.body;
  if (!requested_role_id) return res.status(400).json({ error: 'requested_role_id is required' });

  try {
    const userId = req.user.user_id;

    const appSnap = await db.collection('user_applications').where('user_id', '==', userId).get();
    if (appSnap.empty) return res.status(400).json({ error: 'User not linked to any application' });
    const application_id = appSnap.docs[0].data().application_id;

    const roleDoc = await db.collection('roles').doc(requested_role_id).get();
    if (!roleDoc.exists) return res.status(404).json({ error: 'Requested role not found' });

    const pendingSnap = await db.collection('role_upgrade_requests')
      .where('user_id', '==', userId)
      .where('requested_role_id', '==', requested_role_id)
      .where('status', '==', 'pending')
      .get();
    if (!pendingSnap.empty) return res.status(409).json({ error: 'A pending request for this role already exists' });

    const currentRolesSnap = await db.collection('user_roles').where('user_id', '==', userId).get();
    const current_role_id = currentRolesSnap.empty ? null : currentRolesSnap.docs[0].data().role_id;

    const docRef = await db.collection('role_upgrade_requests').add({
      user_id: userId,
      application_id,
      current_role_id,
      requested_role_id,
      scope_type: scope_type || null,
      scope_id: scope_id || null,
      status: 'pending',
      reason: reason || null,
      reviewed_by: null,
      reviewed_via_client_id: null,
      decision_note: null,
      requested_at: FieldValue.serverTimestamp(),
      reviewed_at: null,
    });

    await writeAuditLog({ eventType: 'role.upgrade_requested', actorType: 'user', actorId: userId, applicationId: application_id, targetType: 'role_upgrade_request', targetId: docRef.id, ip: req.ip });

    res.status(201).json({ message: 'Upgrade request submitted', requestId: docRef.id });
  } catch (error) {
    console.error('Error creating upgrade request:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/role-upgrade-requests', verifyJWT, async (req, res) => {
  try {
    const { status } = req.query;
    let query = db.collection('role_upgrade_requests')
      .where('application_id', '==', req.user.application_id);
    if (status) query = query.where('status', '==', status);

    const snap = await query.get();
    res.json(snap.docs.map(d => ({ id: d.id, ...d.data() })));
  } catch (error) {
    console.error('Error fetching upgrade requests:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/role-upgrade-requests/:id/approve', verifyClientCredentials, async (req, res) => {
  const { decision_note } = req.body;

  try {
    const reqRef = db.collection('role_upgrade_requests').doc(req.params.id);
    const reqDoc = await reqRef.get();
    if (!reqDoc.exists) return res.status(404).json({ error: 'Request not found' });

    const upgradeReq = reqDoc.data();
    if (upgradeReq.application_id !== req.application.id) {
      return res.status(403).json({ error: 'Not authorized for this application' });
    }
    if (upgradeReq.status !== 'pending') {
      return res.status(400).json({ error: `Request is already ${upgradeReq.status}` });
    }

    await db.runTransaction(async (t) => {
      t.update(reqRef, {
        status: 'approved',
        reviewed_via_client_id: req.credential.client_id,
        decision_note: decision_note || null,
        reviewed_at: FieldValue.serverTimestamp(),
      });
      const grantRef = db.collection('user_roles').doc();
      t.set(grantRef, {
        user_id: upgradeReq.user_id,
        role_id: upgradeReq.requested_role_id,
        scope_type: upgradeReq.scope_type || 'application',
        scope_id: upgradeReq.scope_id || null,
        granted_by: null,
        granted_at: FieldValue.serverTimestamp(),
      });
    });

    await writeAuditLog({ eventType: 'role.upgrade_approved', actorType: 'application', actorId: req.credential.client_id, applicationId: req.application.id, targetType: 'role_upgrade_request', targetId: req.params.id, ip: req.ip });

    res.json({ message: 'Request approved and role granted' });
  } catch (error) {
    console.error('Error approving upgrade request:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/role-upgrade-requests/:id/reject', verifyClientCredentials, async (req, res) => {
  const { decision_note } = req.body;

  try {
    const reqRef = db.collection('role_upgrade_requests').doc(req.params.id);
    const reqDoc = await reqRef.get();
    if (!reqDoc.exists) return res.status(404).json({ error: 'Request not found' });

    const upgradeReq = reqDoc.data();
    if (upgradeReq.application_id !== req.application.id) {
      return res.status(403).json({ error: 'Not authorized for this application' });
    }
    if (upgradeReq.status !== 'pending') {
      return res.status(400).json({ error: `Request is already ${upgradeReq.status}` });
    }

    await reqRef.update({
      status: 'rejected',
      reviewed_via_client_id: req.credential.client_id,
      decision_note: decision_note || null,
      reviewed_at: FieldValue.serverTimestamp(),
    });

    await writeAuditLog({ eventType: 'role.upgrade_rejected', actorType: 'application', actorId: req.credential.client_id, applicationId: req.application.id, targetType: 'role_upgrade_request', targetId: req.params.id, ip: req.ip });

    res.json({ message: 'Request rejected' });
  } catch (error) {
    console.error('Error rejecting upgrade request:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.listen(8700, () => console.log('IAM server running on port 8700'));
