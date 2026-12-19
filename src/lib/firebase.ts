import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

/** Startup Firestore connectivity validation per Firebase skill requirements. */
export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutUser() {
  return signOut(auth);
}

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_\-]/g, '');
}

/** Strip undefined values before Firestore writes so strict schema rules never fail. */
function cleanPayload<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

export async function listOwnedCollection<T>(
  collectionName: string,
  ownerId: string,
  maxItems = 50
): Promise<T[]> {
  try {
    const q = query(
      collection(db, collectionName),
      where('ownerId', '==', ownerId),
      limit(maxItems)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as T);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionName);
  }
}

export async function createOwnedDoc(
  collectionName: string,
  docId: string,
  ownerId: string,
  data: Record<string, unknown>,
  includeUpdatedAt = true
): Promise<void> {
  const safeId = docId.replace(/[^a-zA-Z0-9_\-]/g, '');
  const fullPath = `${collectionName}/${safeId}`;
  try {
    const payload: Record<string, unknown> = {
      ...cleanPayload(data),
      ownerId,
      createdAt: serverTimestamp(),
    };
    if (includeUpdatedAt) {
      payload.updatedAt = serverTimestamp();
    }
    await setDoc(doc(db, collectionName, safeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, fullPath);
  }
}

export async function updateOwnedDoc(
  collectionName: string,
  docId: string,
  patch: Record<string, unknown>
): Promise<void> {
  const fullPath = `${collectionName}/${docId}`;
  try {
    await updateDoc(doc(db, collectionName, docId), {
      ...cleanPayload(patch),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, fullPath);
  }
}

export async function deleteOwnedDoc(collectionName: string, docId: string): Promise<void> {
  const fullPath = `${collectionName}/${docId}`;
  try {
    await deleteDoc(doc(db, collectionName, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, fullPath);
  }
}

export async function ensureUserProfile(user: {
  uid: string;
  email: string | null;
  displayName: string | null;
}) {
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return { id: snap.id, ...snap.data() };
    }
    const email = user.email || 'user@dialwise.local';
    const role = email === 'devstar4611@gcplab.me' ? 'admin' : 'operator';
    const profile = {
      uid: user.uid,
      email,
      displayName: user.displayName || email.split('@')[0],
      role,
      orgId: `org_${user.uid.slice(0, 12)}`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profile);
    return { id: user.uid, ...profile };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }
}
