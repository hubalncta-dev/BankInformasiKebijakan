import { Timestamp } from 'firebase/firestore';

export type PolicyCategory = 'Rahasia' | 'Terbuka';

export interface Policy {
  id: string;
  title: string;
  description: string;
  category: PolicyCategory;
  policyDate: string; // ISO date string
  fileUrl: string;
  fileName: string;
  ownerId: string;
  ownerEmail: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface PolicyVersion {
  id: string;
  versionNumber: number;
  fileName: string;
  fileUrl: string;
  createdAt: Timestamp;
  ownerId: string;
  changeLog?: string;
}

export interface UserProfile {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

export type ToastType = 'success' | 'error' | 'info';

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
}
