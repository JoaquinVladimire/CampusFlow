
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js";

import {
  getAuth,
  setPersistence,
  browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";

import {
  getFirestore
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCC10ZliIzxs7nGly4NIBTEbh5h2Y6x-9g",
  authDomain: "campus-flow2-fe0ed.firebaseapp.com",
  projectId: "campus-flow2-fe0ed",
  storageBucket: "campus-flow2-fe0ed.firebasestorage.app",
  messagingSenderId: "825106493866",
  appId: "1:825106493866:web:976142680a1c29e639bbd3"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);

export const authPersistence = setPersistence(
  auth,
  browserLocalPersistence
);
