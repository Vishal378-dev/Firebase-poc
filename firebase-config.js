// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyCCFy1zoi4-EUgwqfhsH5plugQ1UdtJ62c",
  authDomain: "healthy-wares-500206-k2.firebaseapp.com",
  projectId: "healthy-wares-500206-k2",
  storageBucket: "healthy-wares-500206-k2.firebasestorage.app",
  messagingSenderId: "120710182462",
  appId: "1:120710182462:web:ea772758be4c0fbbc4836f",
  measurementId: "G-1RJGBJ66GM"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);