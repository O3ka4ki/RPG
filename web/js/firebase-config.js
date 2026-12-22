/**
 * Firebase 設定ファイル (RPG Status: rpg-new-766c6)
 */
export const firebaseConfig = {
  apiKey: "AIzaSyCIoaValVnG1ecZceMEySOSyhGZJ8lR9Eg",
  authDomain: "rpg-new-766c6.firebaseapp.com",
  projectId: "rpg-new-766c6",
  storageBucket: "rpg-new-766c6.firebasestorage.app",
  messagingSenderId: "88164617712",
  appId: "1:88164617712:web:d9ef0b14b99a5ec24a2135",
  measurementId: "G-5K4YPXX1G6"
};

export function isFirebaseConfigured() {
  return Boolean(
    firebaseConfig &&
    firebaseConfig.apiKey &&
    firebaseConfig.apiKey.startsWith("AIza") &&
    firebaseConfig.projectId &&
    firebaseConfig.projectId !== "YOUR_PROJECT_ID"
  );
}
