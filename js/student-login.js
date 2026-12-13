
import { initializeApp } from
  "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

import {
  getAuth,
  signInAnonymously,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  getFirestore,
  doc,
  getDoc,
  collection,
  addDoc,
  updateDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

// Iowa Organ Studio Web Exercises
const firebaseConfig = {
  apiKey: "AIzaSyBxtpx-CqMK4XWuRtihy0rSNe6AdAS0Gzc",
  authDomain: "organ-practice-tracker.firebaseapp.com",
  projectId: "organ-practice-tracker",
  storageBucket: "organ-practice-tracker.firebasestorage.app",
  messagingSenderId: "68830167607",
  appId: "1:68830167607:web:849cf39d0199ac317c75b2",
  measurementId: "G-XFM4VKFHWB"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const STORAGE_KEY = "iowaOrganStudentUid";

const loginForm = document.getElementById("studentLoginForm");
const uidInput = document.getElementById("studentUidInput");
const loggedOut = document.getElementById("studentLoggedOut");
const loggedIn = document.getElementById("studentLoggedIn");
const loginName = document.getElementById("studentLoginName");
const logoutButton = document.getElementById("studentLogoutButton");
const message = document.getElementById("studentLoginMessage");

function showMessage(text) {
  message.textContent = text;
}

function showLoggedOut() {
  loggedOut.hidden = false;
  loggedIn.hidden = true;
  loginName.textContent = "";
  document.getElementById("loginToggle").textContent = "♙ Student login";
}

function showLoggedIn(name) {
  loggedOut.hidden = true;
  loggedIn.hidden = false;
  loginName.textContent = `Logged in as ${name}`;
  showMessage("");
  document.getElementById("loginToggle").textContent = `♙ ${name}`;
  window.dispatchEvent(new CustomEvent("js-bach-student-login", {detail: {name}}));
}

async function loginWithUid(uid) {
  uid = uid.trim();

  if (!/^\d{8}$/.test(uid)) {
    showMessage("Please enter your eight-digit student UID.");
    return;
  }

  showMessage("Checking student UID...");

  try {
    const studentRef = doc(db, "users", uid);
    const snapshot = await getDoc(studentRef);

    if (!snapshot.exists()) {
      showMessage("Student UID not found.");
      return;
    }

    const student = snapshot.data();
    const name = student.name || uid;

    localStorage.setItem(STORAGE_KEY, uid);

    showLoggedIn(name);

  } catch (error) {
    console.error("Student login error:", error);
    showMessage("Could not connect to Firebase.");
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  await loginWithUid(uidInput.value);
});

logoutButton.addEventListener("click", () => {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(ATTEMPT_KEY);

  uidInput.value = "";
  showLoggedOut();
  showMessage("");
  window.dispatchEvent(new Event("js-bach-student-logout"));
});

// Establish Firebase Authentication before reading Firestore.
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    try {
      await signInAnonymously(auth);
    } catch (error) {
      console.error("Firebase authentication failed:", error);
      showMessage("Could not connect to Firebase.");
    }
    return;
  }

  const savedUid = localStorage.getItem(STORAGE_KEY);

  if (savedUid) {
    await loginWithUid(savedUid);
  } else {
    showLoggedOut();
  }
});


/* =========================================================
   J. S. Bach exercise activity
   ========================================================= */

const APP_ID = "js-bach";
const MAX_ATTEMPT_SECONDS = 300;
const MIN_ATTEMPT_SECONDS = 60;

// Kept only so logout can clear any value an older version left behind.
const ATTEMPT_KEY = "iowaOrganJsBachCurrentAttempt";

// A bass line counts as practice only after 60 continuous seconds in a
// visible tab. Nothing is written to Firebase before then, so quickly
// generating new lines creates no records. Attempts are kept in memory.
let activeAttempt = null;
let creditTimer = null;
let attemptQueue = Promise.resolve();

function attemptSeconds(attempt) {
  return Math.min(
    MAX_ATTEMPT_SECONDS,
    Math.max(0, Math.floor(((attempt.endedAt || Date.now()) - attempt.startedAt) / 1000))
  );
}

function cancelCreditTimer() {
  if (creditTimer !== null) {
    clearTimeout(creditTimer);
    creditTimer = null;
  }
}

async function saveQualifiedAttempt(attempt) {
  if (attempt.saved || attempt.saving || attemptSeconds(attempt) < MIN_ATTEMPT_SECONDS) return;
  attempt.saving = true;

  try {
    if (!auth.currentUser || localStorage.getItem(STORAGE_KEY) !== attempt.uid) return;

    const attemptRef = await addDoc(
      collection(db, "users", attempt.uid, "webPractice"),
      {
        app: APP_ID,
        exercise: attempt.title,
        key: attempt.key,
        startedAt: serverTimestamp(),
        durationSeconds: attemptSeconds(attempt)
      }
    );

    attempt.saved = attemptRef.id;
  } catch (error) {
    console.error("Could not save qualified practice:", error);
  } finally {
    attempt.saving = false;
  }
}

async function finishAttempt(attempt) {
  if (!attempt || attemptSeconds(attempt) < MIN_ATTEMPT_SECONDS) return;

  await saveQualifiedAttempt(attempt);

  if (attempt.saved) {
    try {
      await updateDoc(
        doc(db, "users", attempt.uid, "webPractice", attempt.saved),
        { durationSeconds: attemptSeconds(attempt) }
      );
    } catch (error) {
      console.warn("Could not finalize practice duration:", error);
    }
  }
}

function startAttempt() {
  cancelCreditTimer();

  const previous = activeAttempt;
  const uid = localStorage.getItem(STORAGE_KEY);

  // Visitors can use the exercises without logging in.
  activeAttempt = null;

  if (previous) {
    previous.endedAt = Date.now();
    attemptQueue = attemptQueue
      .then(() => finishAttempt(previous))
      .catch((error) => console.error(error));
  }

  if (!uid || !auth.currentUser) return;

  const title = document.getElementById("titlePill")?.textContent?.trim() || "Unknown exercise";
  const key = document.getElementById("keyPillValue")?.textContent?.trim() || "Unknown key";

  const attempt = { uid, title, key, startedAt: Date.now(), saved: null, saving: false };
  activeAttempt = attempt;

  creditTimer = setTimeout(() => {
    attemptQueue = attemptQueue
      .then(() => saveQualifiedAttempt(attempt))
      .catch((error) => console.error(error));
  }, MIN_ATTEMPT_SECONDS * 1000);
}

// Finalize when the page is hidden. A short attempt produces no write.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && activeAttempt) {
    cancelCreditTimer();
    const attempt = activeAttempt;
    attempt.endedAt = Date.now();
    activeAttempt = null;
    attemptQueue = attemptQueue
      .then(() => finishAttempt(attempt))
      .catch((error) => console.error(error));
  }
});

// Expose a safe function for the exercise script.
window.recordBassLineAttempt = startAttempt;
