/* ============================================================================
   FIREBASE BACKEND (OPTIONAL, DROP-IN)
   ============================================================================
   This module makes the game's login + progress sync with a real Firebase
   backend instead of localStorage. To enable:

   1. Create a Firebase project at https://console.firebase.google.com
   2. Enable "Authentication" → Email/Password sign-in method.
   3. Enable "Firestore Database" (production mode).
   4. Copy future/firebase/config.template.json → config.js and fill keys.
   5. Add Firebase CDN scripts to index.html (see comment at bottom).
   6. Swap the localStorage store for firebaseStore() in the engine.

   Progress shape saved per user (Firestore document):
     users/{email}
       method: "password"
       progress: {
         stats: { done: n, found: n, streak: n },
         m: {
           audio:    { easy: n, medium: n, hard: n },
           video:    { easy: n, medium: n, hard: n },
           pictures: { easy: n, medium: n, hard: n }
         }
       }
   ========================================================================== */

"use strict";

/* Usage (replace the localStorage functions in script.js): */
const fbStore = {
  connect() {
    // Called once DOM is ready and firebase is loaded.
    return typeof firebase !== "undefined" && !!configKeySet();
  },

  configKeySet() {
    try {
      const c = window.FIREBASE_CONFIG;
      return c && c.apiKey && c.apiKey.startsWith("AIza");
    } catch (e) { return false; }
  },

  async login(email, password) {
    await firebase.auth().signInWithEmailAndPassword(email, password);
    return this.download();
  },

  async register(email, password) {
    // Progress auto-initialized to zero via onAuthStateChanged default seed.
    await firebase.auth().createUserWithEmailAndPassword(email, password);
    return this.download();
  },

  async logout() { await firebase.auth().signOut(); },

  async download() {
    const u = firebase.auth().currentUser;
    if (!u) return null;
    try {
      const snap = await firebase.firestore().collection("users").doc(u.uid).get();
      return (snap.exists && snap.data().progress) || null;
    } catch (e) { return null; }
  },

  async upload(progress) {
    const u = firebase.auth().currentUser;
    if (!u) return;
    try {
      await firebase.firestore().collection("users").doc(u.uid).set({
        progress, method: "password"
      }, { merge: true });
    } catch (e) { console.warn("Firestore save failed", e); }
  }
};

/* ---------------------------------------------------------------------------
   Add to index.html <body> BEFORE script.js:

   <script src="https://www.gstatic.com/firebasejs/10.7.1/firebase-app-compat.js"></script>
   <script src="https://www.gstatic.com/firebasejs/10.7.1/firebase-auth-compat.js"></script>
   <script src="https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore-compat.js"></script>
   <script src="future/firebase/config.js"></script>
   <!-- then <script src="script.js"></script> -->
--------------------------------------------------------------------------- */