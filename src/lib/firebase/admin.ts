import "server-only";
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { requireEnv } from "@/lib/env";

function adminApp(): App {
  const existing = getApps()[0];
  if (existing) return existing;
  const env = requireEnv("firebaseAdmin");
  return initializeApp({
    credential: cert({
      projectId: env.FIREBASE_PROJECT_ID,
      clientEmail: env.FIREBASE_CLIENT_EMAIL,
      privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    }),
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET || undefined,
  });
}

export const adminAuth = () => getAuth(adminApp());
export const adminDb = () => {
  const db = getFirestore(adminApp());
  db.settings({ ignoreUndefinedProperties: true });
  return db;
};
export const adminStorage = () => getStorage(adminApp());
