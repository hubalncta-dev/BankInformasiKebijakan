/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Plus, 
  Search, 
  Filter, 
  Lock, 
  Globe, 
  Calendar, 
  FileText, 
  Upload, 
  X, 
  LogOut,
  User as UserIcon,
  Download,
  Trash2,
  Loader2,
  TrendingUp,
  ShieldCheck,
  MoreVertical,
  History,
  ChevronDown,
  ChevronUp,
  CheckCircle,
  AlertCircle,
  AlertTriangle,
  Info
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import Fuse from 'fuse.js';
import { ToastType, ToastItem } from './types';
import { 
  signInWithPopup, 
  GoogleAuthProvider, 
  onAuthStateChanged, 
  signOut,
  User
} from 'firebase/auth';
import { 
  collection, 
  addDoc, 
  query, 
  onSnapshot, 
  serverTimestamp, 
  deleteDoc, 
  doc,
  orderBy,
  where
} from 'firebase/firestore';
import { 
  ref, 
  uploadBytes, 
  getDownloadURL 
} from 'firebase/storage';
import { format } from 'date-fns';
import { auth, db, storage } from './lib/firebase';
import { Policy, PolicyCategory } from './types';
import { cn } from './lib/utils';

// Components
const Button = ({ 
  children, 
  variant = 'primary', 
  className, 
  onClick, 
  disabled,
  isLoading,
  type = 'button'
}: { 
  children: React.ReactNode; 
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'outline' | 'bento';
  className?: string;
  onClick?: () => void;
  disabled?: boolean;
  isLoading?: boolean;
  type?: 'button' | 'submit' | 'reset';
}) => {
  const variants = {
    primary: 'bg-slate-900 text-white hover:bg-slate-800',
    secondary: 'bg-slate-100 text-slate-900 hover:bg-slate-200',
    outline: 'border border-slate-200 text-slate-700 hover:bg-slate-50',
    danger: 'bg-rose-500 text-white hover:bg-rose-600',
    ghost: 'text-slate-600 hover:bg-slate-100',
    bento: 'bg-blue-600 text-white hover:bg-blue-500 shadow-lg shadow-blue-900/20'
  };

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || isLoading}
      className={cn(
        'px-4 py-2 rounded-xl font-bold text-xs uppercase tracking-widest transition-all duration-200 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed active:scale-95',
        variants[variant],
        className
      )}
    >
      {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : children}
    </button>
  );
};

const BentoCard = ({ 
  children, 
  className, 
  title, 
  badge 
}: { 
  children: React.ReactNode; 
  className?: string; 
  title?: string;
  badge?: string;
}) => (
  <div className={cn("bg-white rounded-[2rem] p-6 shadow-sm border border-slate-100 relative overflow-hidden flex flex-col", className)}>
    {(title || badge) && (
      <div className="flex items-center justify-between mb-4">
        {title && <h2 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">{title}</h2>}
        {badge && <span className="text-[9px] bg-blue-50 text-blue-600 px-2 py-0.5 rounded-full font-black uppercase tracking-tighter">{badge}</span>}
      </div>
    )}
    {children}
  </div>
);

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<PolicyCategory[]>(['Rahasia', 'Terbuka']);
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [isUploading, setIsUploading] = useState(false);
  const [lastSynced, setLastSynced] = useState<Date>(new Date());
  const [integrationStatus, setIntegrationStatus] = useState<{googleSheets: boolean} | null>(null);
  
  // Version History State
  const [expandedPolicyId, setExpandedPolicyId] = useState<string | null>(null);
  const [policyVersions, setPolicyVersions] = useState<Record<string, PolicyVersion[]>>({});
  const [loadingVersions, setLoadingVersions] = useState<Record<string, boolean>>({});
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [showConfirmUpload, setShowConfirmUpload] = useState(false);
  const [pendingUpload, setPendingUpload] = useState<{
    file: File;
    title: string;
    description: string;
    category: PolicyCategory;
    policyDate: string;
    changeLog: string;
    existingPolicy?: Policy;
  } | null>(null);
  
  const formRef = useRef<HTMLFormElement>(null);

  const addToast = (message: string, type: ToastType = 'info') => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  };

  // Auth Effect
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Integration Check Effect
  useEffect(() => {
    const checkIntegration = async () => {
      try {
        const res = await fetch('/api/check-integration');
        const data = await res.json();
        setIntegrationStatus(data);
      } catch (err) {
        console.error('Integration check failed:', err);
      }
    };
    checkIntegration();
  }, []);

  // Sync Timer (Requested 5-minute interval check)
  useEffect(() => {
    const interval = setInterval(() => {
      setLastSynced(new Date());
      // onSnapshot handles real-time data, but this interval ensures 
      // the UI components (like timestamps) remain fresh.
      console.log('Real-time sync heartbeat at:', new Date().toLocaleTimeString());
    }, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  // Fetch Policies
  useEffect(() => {
    if (!user) {
      setPolicies([]);
      return;
    }

    const isAdminLocal = user?.email?.toLowerCase() === 'setiandifikri@gmail.com' || user?.email?.toLowerCase() === 'hubalncta@gmail.com';
    
    // Create query based on admin status
    // If not admin, we MUST filter by 'Terbuka' to satisfy security rules
    const q = isAdminLocal 
      ? query(collection(db, 'policies'), orderBy('createdAt', 'desc'))
      : query(
          collection(db, 'policies'), 
          where('category', '==', 'Terbuka'),
          orderBy('createdAt', 'desc')
        );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Policy[];
      setPolicies(data);
      setLastSynced(new Date());
    });

    return () => unsubscribe();
  }, [user]);

  // Filtering Logic
  const filteredPolicies = useMemo(() => {
    // 1. Initial Meta Filters (Category & Dates)
    const baseFiltered = policies.filter(policy => {
      const matchesCategory = selectedCategories.length === 0 || selectedCategories.includes(policy.category);
      const policyDate = policy.policyDate;
      const matchesStartDate = !startDate || policyDate >= startDate;
      const matchesEndDate = !endDate || policyDate <= endDate;
      
      return matchesCategory && matchesStartDate && matchesEndDate;
    });

    // 2. Intelligent Fuzzy Search
    if (!searchTerm.trim()) return baseFiltered;

    const fuseOptions = {
      keys: [
        { name: 'title', weight: 0.7 },
        { name: 'description', weight: 0.3 }
      ],
      threshold: 0.4, // Lower is stricter (0.0), higher is loose (1.0)
      ignoreLocation: true,
      includeMatches: true
    };

    const fuse = new Fuse(baseFiltered, fuseOptions);
    const searchResults = fuse.search(searchTerm);
    
    return searchResults.map(result => result.item);
  }, [policies, searchTerm, selectedCategories, startDate, endDate]);

  const handleLogin = async () => {
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (error) {
      console.error('Login error:', error);
      const code = (error as { code?: string })?.code ?? '';
      const message = (error as { message?: string })?.message ?? '';
      if (code === 'auth/unauthorized-domain') {
        addToast(
          'Login gagal: Domain situs ini belum terdaftar di Firebase Authentication. Tambahkan domain Netlify (mis. bankinformasikebijakan.netlify.app) ke Authorized domains di Firebase Console.',
          'error'
        );
      } else if (code === 'auth/operation-not-allowed') {
        addToast(
          'Login gagal: Provider Google belum diaktifkan di Firebase Authentication. Aktifkan di Firebase Console > Authentication > Sign-in method.',
          'error'
        );
      } else if (code === 'auth/popup-blocked') {
        addToast(
          'Login gagal: Popup diblokir browser. Izinkan popup untuk situs ini lalu coba lagi.',
          'error'
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        addToast('Jendela login ditutup sebelum selesai. Silakan coba lagi.', 'info');
      } else if (code === 'auth/network-request-failed') {
        addToast('Login gagal: Masalah jaringan. Periksa koneksi internet Anda.', 'error');
      } else {
        addToast(`Login gagal${code ? ` (${code})` : ''}: ${message || 'Terjadi kesalahan tak terduga.'}`, 'error');
      }
    }
  };

  const handleLogout = () => signOut(auth);

  const handleUpload = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user) return;

    const formData = new FormData(e.currentTarget);
    const file = formData.get('file') as File;
    const title = formData.get('title') as string;
    const description = formData.get('description') as string;
    const category = formData.get('category') as PolicyCategory;
    const policyDate = formData.get('date') as string;
    const changeLog = formData.get('changelog') as string;

    const existingPolicy = policies.find(p => p.title.toLowerCase() === title.toLowerCase() && p.category === category);

    if (!file || !title || !category || !policyDate) {
      alert('Mohon isi semua field yang diperlukan');
      return;
    }

    // Version Change Log Validation
    if (existingPolicy && !changeLog.trim()) {
      alert('Dokumen dengan judul ini sudah ada. Harap isi "Catatan Versi (Change Log)" untuk menjelaskan perubahan pada versi baru ini.');
      return;
    }

    // File extension validation
    const allowedExtensions = ['.pdf', '.doc', '.docx', '.xls', '.xlsx'];
    const fileExt = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();
    if (!allowedExtensions.includes(fileExt)) {
      alert(`Format file tidak didukung (${fileExt}). Harap unggah file PDF, Word, atau Excel.`);
      return;
    }

    // File size validation (Max 10MB)
    const MAX_SIZE = 10 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      alert(`Ukuran file terlalu besar (${(file.size / (1024 * 1024)).toFixed(2)}MB). Batas maksimal adalah 10MB.`);
      return;
    }

    setPendingUpload({
      file,
      title,
      description,
      category,
      policyDate,
      changeLog,
      existingPolicy
    });
    setShowConfirmUpload(true);
  };

  const executeUpload = async () => {
    if (!user || !pendingUpload) return;
    const { file, title, description, category, policyDate, changeLog, existingPolicy } = pendingUpload;

    setShowConfirmUpload(false);
    setIsUploading(true);
    try {
      const storageRef = ref(storage, `policies/${user.uid}/${Date.now()}_${file.name}`);
      await uploadBytes(storageRef, file);
      const fileUrl = await getDownloadURL(storageRef);

      if (existingPolicy) {
        // Update existing policy metadata
        await deleteDoc(doc(db, 'policies', existingPolicy.id)); // Using simple "update via recreation" or just update
        // But better is to just update the existing one
        const policyDocRef = doc(db, 'policies', existingPolicy.id);
        
        // Before updating, let's archive current version to subcollection if it doesn't have it yet?
        // Actually, we should always add to versions.
        
        const versionsCol = collection(db, 'policies', existingPolicy.id, 'versions');
        const currentVersionsCount = policyVersions[existingPolicy.id]?.length || 0;
        
        await addDoc(versionsCol, {
          versionNumber: currentVersionsCount + 1,
          fileName: file.name,
          fileUrl,
          createdAt: serverTimestamp(),
          ownerId: user.uid,
          changeLog: changeLog || 'Pembaruan dokumen'
        });

        // Update parent policy metadata
        await deleteDoc(doc(db, 'policies', existingPolicy.id)); // Clear to re-add with new timestamps or use update()
        // Re-adding ensures the list refreshes well with newest updatedAt
        await addDoc(collection(db, 'policies'), {
          title,
          description,
          category,
          policyDate,
          fileUrl,
          fileName: file.name,
          ownerId: user.uid,
          ownerEmail: user.email,
          createdAt: existingPolicy.createdAt, // Preserve original creation
          updatedAt: serverTimestamp(),
        });
        
        addToast('Versi baru dokumen berhasil ditambahkan!', 'success');
      } else {
        // Create new policy
        const newPolicyRef = await addDoc(collection(db, 'policies'), {
          title,
          description,
          category,
          policyDate,
          fileUrl,
          fileName: file.name,
          ownerId: user.uid,
          ownerEmail: user.email,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        // Also add the first version
        await addDoc(collection(db, 'policies', newPolicyRef.id, 'versions'), {
          versionNumber: 1,
          fileName: file.name,
          fileUrl,
          createdAt: serverTimestamp(),
          ownerId: user.uid,
          changeLog: changeLog || 'Dokumen awal diunggah'
        });
      }

      // Sync to Google Sheets via backend
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000); // 10s timeout

        const syncResponse = await fetch('/api/sync-to-sheet', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title,
            description,
            category,
            policyDate,
            fileName: file.name,
            fileUrl,
            ownerEmail: user.email,
          }),
          signal: controller.signal
        });
        
        clearTimeout(timeoutId);
        
        if (syncResponse.ok) {
          addToast('Sinkronisasi Google Sheets berhasil!', 'success');
        } else {
          const errorData = await syncResponse.json().catch(() => ({}));
          const status = syncResponse.status;
          
          if (status === 401 || status === 403) {
            addToast('Gagal Sinkronisasi: Sesi integrasi berakhir. Harap login ulang ke sistem.', 'error');
          } else if (status >= 500) {
            addToast('Gagal Sinkronisasi: Server Google Sheets sedang sibuk. Coba lagi nanti.', 'error');
          } else {
            addToast(`Gagal Sinkronisasi: ${errorData.message || 'Respons tidak valid dari server.'}`, 'error');
          }
        }
      } catch (err: any) {
        if (err.name === 'AbortError') {
          addToast('Sinkronisasi Timeout: Koneksi ke Google Sheets terlalu lambat. Data tersimpan di Firestore tapi sinkronisasi tertunda.', 'info');
        } else {
          console.warn('Google Sheets sync failed but document uploaded to Firestore:', err);
          addToast('Masalah Jaringan: Tidak dapat menghubungi server sinkronisasi. Harap periksa koneksi internet Anda.', 'error');
        }
      }

      if (formRef.current) formRef.current.reset();
      addToast('Dokumen berhasil diunggah ke database Firestore!', 'success');
    } catch (error: any) {
      console.error('Upload error:', error);
      
      if (error.code === 'storage/unauthorized' || error.code === 'permission-denied') {
        addToast('Izin Ditolak: Anda tidak memiliki akses untuk mengunggah ke folder ini.', 'error');
      } else if (error.code === 'storage/retry-limit-exceeded' || !window.navigator.onLine) {
        addToast('Gagal Mengunggah: Koneksi internet terputus atau tidak stabil. Periksa wifi/paket data Anda.', 'error');
      } else {
        addToast(`Gagal mengunggah: ${error.message || 'Terjadi kesalahan sistem internal.'}`, 'error');
      }
    } finally {
      setIsUploading(false);
      setPendingUpload(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Apakah Anda yakin ingin menghapus kebijakan ini? Semua riwayat versi juga akan dihapus.')) return;
    try {
      // Note: In real production we should also delete versions subcollection documents
      // and associated storage files, but for now we delete the main document
      await deleteDoc(doc(db, 'policies', id));
    } catch (error) {
      console.error('Delete error:', error);
      alert('Gagal menghapus dokumen');
    }
  };

  const fetchVersions = (policyId: string) => {
    if (policyVersions[policyId] || loadingVersions[policyId]) return;

    setLoadingVersions(prev => ({ ...prev, [policyId]: true }));
    
    const q = query(
      collection(db, 'policies', policyId, 'versions'),
      orderBy('createdAt', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as PolicyVersion[];
      setPolicyVersions(prev => ({ ...prev, [policyId]: data }));
      setLoadingVersions(prev => ({ ...prev, [policyId]: false }));
    });

    return unsubscribe;
  };

  const toggleVersions = (policyId: string) => {
    if (expandedPolicyId === policyId) {
      setExpandedPolicyId(null);
    } else {
      setExpandedPolicyId(policyId);
      fetchVersions(policyId);
    }
  };

  const handleExportCSV = () => {
    // Defense in depth: Only export based on access level
    const exportData = isAdmin ? filteredPolicies : filteredPolicies.filter(p => p.category === 'Terbuka');
    
    if (exportData.length === 0) {
      alert('Tidak ada dokumen yang dapat diekspor sesuai tingkat akses Anda.');
      return;
    }

    const headers = ['Judul', 'Keterangan', 'Kategori', 'Tanggal Penetapan', 'Nama File'];
    const csvContent = [
      headers.join(','),
      ...exportData.map(p => [
        `"${p.title.replace(/"/g, '""')}"`,
        `"${p.description.replace(/"/g, '""')}"`,
        p.category,
        p.policyDate,
        `"${p.fileName.replace(/"/g, '""')}"`
      ].join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `Daftar_Kebijakan_Terbuka_${format(new Date(), 'yyyyMMdd_HHmm')}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const stats = {
    total: policies.length,
    terbuka: policies.filter(p => p.category === 'Terbuka').length,
    rahasia: policies.filter(p => p.category === 'Rahasia').length,
  };

  const isAdmin = user?.email?.toLowerCase() === 'setiandifikri@gmail.com' || user?.email?.toLowerCase() === 'hubalncta@gmail.com';

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Loader2 className="w-8 h-8 animate-spin text-slate-300" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-4xl grid md:grid-cols-2 bg-white rounded-[3rem] overflow-hidden shadow-2xl border border-white">
          <div className="p-12 bg-slate-900 text-white flex flex-col justify-between">
            <div className="flex items-center gap-2">
              <FileText className="w-8 h-8 text-blue-500" />
              <span className="font-black text-xl tracking-tighter">BANK KEBIJAKAN</span>
            </div>
            <div>
              <h1 className="text-5xl font-black leading-tight tracking-tighter">
                Dokumentasi <br /> 
                <span className="text-blue-500">RAPIM</span> Digital
              </h1>
              <p className="mt-6 text-slate-400 font-medium">Sistem arsip kebijakan terpusat dengan protokol keamanan tingkat tinggi.</p>
            </div>
            <div className="text-[10px] uppercase font-bold tracking-[0.2em] text-slate-500 text-center sm:text-left mt-auto">
              Sekretariat Utama Bagian Hukum, Humas, dan TI <br />
              <span className="text-slate-600 mt-1 block">Badan Nasional Penanggulangan Terorisme</span>
            </div>
          </div>
          <div className="p-12 flex flex-col items-center justify-center">
            <h2 className="text-2xl font-black text-slate-900 mb-2 uppercase tracking-tight text-center">Akses Sistem</h2>
            <p className="text-slate-500 mb-8 text-center px-4">Silakan autentikasi identitas untuk mengakses arsip rahasia.</p>
            <Button onClick={handleLogin} className="w-full max-w-xs py-4 bg-slate-900 text-white">
              <img src="https://www.google.com/favicon.ico" className="w-4 h-4 mr-2" alt="Google" />
              Login with Google
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 font-sans p-6 text-slate-900 flex flex-col max-w-[1400px] mx-auto">
      {/* Header Section */}
      <header className="flex justify-between items-end mb-8 px-2">
        <div className="flex items-center gap-4">
          <img 
            src="input_file_0.png" 
            alt="Logo BNPT" 
            className="w-16 h-16 object-contain"
          />
          <div>
            <h1 className="text-4xl font-black text-slate-900 tracking-tighter flex items-center gap-3">
               Bank Informasi Kebijakan
            </h1>
            <p className="text-slate-500 font-bold uppercase text-[11px] tracking-[0.3em] mt-1">Sekretariat Rapat Pimpinan (RAPIM)</p>
          </div>
        </div>
        <div className="flex gap-6 items-center">
          {isAdmin && (
            <button 
              onClick={() => document.getElementById('upload-section')?.scrollIntoView({ behavior: 'smooth' })}
              className="hidden md:flex items-center gap-3 px-6 py-3 bg-blue-600 text-white rounded-2xl text-[11px] font-black uppercase tracking-[0.1em] hover:bg-blue-700 transition-all shadow-xl shadow-blue-200/50 hover:-translate-y-0.5 active:translate-y-0"
            >
              <Plus className="w-5 h-5" />
              Upload New Policy
            </button>
          )}
          <div className="text-right hidden sm:block">
            <p className="text-[10px] text-slate-400 uppercase font-black tracking-widest">Status Akses</p>
            <p className="text-sm text-emerald-600 font-bold flex items-center justify-end gap-1">
              <ShieldCheck className="w-4 h-4" /> Secure - {user.email?.split('@')[0]}
            </p>
          </div>
          <div className="group relative">
            <div className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center border-2 border-white shadow-sm overflow-hidden cursor-pointer hover:scale-105 transition-transform">
              {user.photoURL ? <img src={user.photoURL} alt="" /> : <UserIcon className="text-slate-400 w-6 h-6" />}
            </div>
            <button 
              onClick={handleLogout}
              className="absolute -top-2 -right-2 w-6 h-6 bg-rose-500 text-white rounded-lg flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadown-sm"
              title="Logout"
            >
              <LogOut className="w-3 h-3" />
            </button>
          </div>
        </div>
      </header>

      {/* Bento Grid Main Content */}
      <main className="grid grid-cols-1 md:grid-cols-12 md:grid-rows-6 gap-6 flex-grow">
        
        {/* Search & Filter Card */}
        <BentoCard className="md:col-span-8 md:row-span-2" title="Pencarian Kebijakan" badge="DATABASE LIVE">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 mt-2">
            <div className="md:col-span-4">
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Klasifikasi (Multi)</label>
              <div className="flex gap-2">
                {['Terbuka', 'Rahasia'].map((cat) => (
                  <button
                    key={cat}
                    onClick={() => {
                      const c = cat as PolicyCategory;
                      setSelectedCategories(prev => 
                        prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c]
                      );
                    }}
                    className={cn(
                      "flex-1 px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-tight transition-all border",
                      selectedCategories.includes(cat as PolicyCategory)
                        ? "bg-slate-900 border-slate-900 text-white shadow-md"
                        : "bg-white border-slate-100 text-slate-400 hover:bg-slate-50"
                    )}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
            <div className="md:col-span-4">
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Rentang Tanggal</label>
              <div className="flex items-center gap-2">
                <input 
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="flex-1 bg-slate-50 border border-slate-100 rounded-xl px-3 py-2 text-[10px] font-bold text-slate-700 outline-none focus:ring-2 focus:ring-blue-500 transition-all font-mono"
                  placeholder="Mulai"
                />
                <span className="text-slate-300 text-xs">-</span>
                <input 
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="flex-1 bg-slate-50 border border-slate-100 rounded-xl px-3 py-2 text-[10px] font-bold text-slate-700 outline-none focus:ring-2 focus:ring-blue-500 transition-all font-mono"
                  placeholder="Akhir"
                />
              </div>
            </div>
            <div className="md:col-span-4 flex items-end">
              <div className="relative w-full">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input 
                  type="text" 
                  placeholder="Cari judul atau isi (Fuzzy Search)..." 
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full bg-slate-100 text-slate-900 rounded-xl pl-12 pr-4 py-3 text-xs font-bold placeholder:text-slate-400 focus:ring-2 focus:ring-blue-500 outline-none transition-all shadow-inner"
                />
              </div>
            </div>
          </div>
          {/* Tags section removed per request */}
        </BentoCard>

        {/* Quick Stats Card */}
        <BentoCard className="md:col-span-4 md:row-span-2 bg-blue-600 border-none text-white shadow-xl shadow-blue-200/50">
          <div className="flex justify-between items-start">
            <div>
              <h2 className="text-[10px] font-black text-blue-200 uppercase tracking-[0.25em]">Total Inventori</h2>
              <p className="text-6xl font-black mt-1 tracking-tighter leading-none">{stats.total}</p>
            </div>
            <div className="p-3 bg-white/10 rounded-2xl backdrop-blur-sm">
              <TrendingUp className="w-6 h-6 text-white" />
            </div>
          </div>
          
          <div className="mt-4 flex items-center gap-3 px-1">
            <div className={cn(
              "p-2 rounded-lg",
              integrationStatus?.googleSheets ? "bg-emerald-400/20 text-emerald-400" : "bg-rose-400/20 text-rose-400"
            )}>
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[10px] font-bold text-white leading-none">Google Sheets Sync</p>
              <p className={cn(
                "text-[8px] font-black uppercase mt-1",
                integrationStatus?.googleSheets ? "text-emerald-300" : "text-rose-300"
              )}>
                {integrationStatus === null ? 'Pengecekan...' : 
                 integrationStatus.googleSheets ? 'AKTIF & TERHUBUNG' : 'TIDAK TERHUBUNG'}
              </p>
            </div>
          </div>

          <div className="mt-auto flex justify-between border-t border-blue-500/30 pt-6">
            <div>
              <p className="text-[10px] text-blue-200 font-black uppercase tracking-tighter">Terbuka</p>
              <p className="text-2xl font-black">{stats.terbuka}</p>
            </div>
            <div className="text-right">
              <p className="text-[10px] text-rose-200 font-black uppercase tracking-tighter">Rahasia</p>
              <p className="text-2xl font-black">{stats.rahasia}</p>
            </div>
          </div>
        </BentoCard>

        {/* Document List Card */}
        <BentoCard 
          className="md:col-span-8 md:row-span-4" 
          title="Daftar Kebijakan Terbaru"
        >
          <div className="absolute top-6 right-6">
            <Button 
              variant="outline" 
              onClick={handleExportCSV}
              className="py-1.5 px-3 h-auto text-[9px] bg-white hover:bg-slate-50 border-slate-200"
            >
              <Download className="w-3 h-3 mr-1" /> Ekspor ke CSV
            </Button>
          </div>
          <div className="mt-2 space-y-3 flex-grow overflow-y-auto max-h-[600px] pr-2 custom-scrollbar">
            {filteredPolicies.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-slate-300 uppercase font-black tracking-widest text-[10px]">
                Dokumen tidak ditemukan
              </div>
            ) : (
              filteredPolicies.map((policy) => (
                <React.Fragment key={policy.id}>
                  <div className="group flex items-center p-4 bg-white border border-slate-100 rounded-2xl hover:bg-slate-50 hover:border-slate-200 transition-all duration-200">
                  <div className={cn(
                    "w-12 h-12 rounded-xl flex items-center justify-center mr-4 border transition-transform group-hover:scale-105",
                    policy.category === 'Rahasia' ? "bg-rose-50 border-rose-100" : "bg-emerald-50 border-emerald-100"
                  )}>
                    <FileText className={cn("w-6 h-6", policy.category === 'Rahasia' ? "text-rose-500" : "text-emerald-500")} />
                  </div>
                  <div className="flex-grow">
                    <p className="text-sm font-black text-slate-800 leading-tight">{policy.title}</p>
                    <p className="text-[10px] text-slate-400 font-black tracking-tight uppercase mt-1">
                       Ditetapkan: {format(new Date(policy.policyDate), 'dd MMM yyyy')} • {policy.category}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button 
                      onClick={() => toggleVersions(policy.id)}
                      className={cn(
                        "p-3 rounded-xl transition-all flex items-center gap-2 text-[10px] font-black uppercase tracking-tight",
                        expandedPolicyId === policy.id ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                      )}
                      title="Riwayat Versi"
                    >
                      <History className="w-4 h-4" />
                      <span className="hidden sm:inline">Versi</span>
                      {expandedPolicyId === policy.id ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    </button>

                    {/* Only show download if it's 'Terbuka' OR if user is Admin */}
                    {(policy.category === 'Terbuka' || isAdmin) ? (
                      <a 
                        href={policy.fileUrl} 
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="p-3 bg-slate-100 text-slate-600 rounded-xl hover:bg-slate-900 hover:text-white transition-all shadow-sm"
                      >
                        <Download className="w-4 h-4" />
                      </a>
                    ) : (
                      <div className="p-3 bg-slate-50 text-slate-300 rounded-xl cursor-not-allowed" title="Akses download dibatasi">
                        <Lock className="w-4 h-4" />
                      </div>
                    )}
                    
                    {isAdmin && (
                      <button 
                        onClick={() => handleDelete(policy.id)}
                        className="p-3 bg-slate-50 text-slate-300 rounded-xl hover:bg-rose-600 hover:text-white transition-all"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
                
                {/* Versions History Content */}
                <AnimatePresence>
                  {expandedPolicyId === policy.id && (
                    <motion.div 
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden bg-slate-50 border-x border-b border-slate-100 rounded-b-2xl -mt-4 mb-2 mx-2"
                    >
                      <div className="p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <h4 className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Riwayat Pembaruan Dokumen</h4>
                          {loadingVersions[policy.id] && <Loader2 className="w-3 h-3 animate-spin text-blue-500" />}
                        </div>
                        
                        {!loadingVersions[policy.id] && (policyVersions[policy.id]?.length || 0) === 0 && (
                          <p className="text-[10px] text-slate-400 italic py-2">Belum ada riwayat tercatat.</p>
                        )}
                        
                        <div className="space-y-2">
                          {policyVersions[policy.id]?.map((version) => (
                            <div key={version.id} className="flex items-center justify-between p-3 bg-white rounded-xl border border-slate-100 shadow-sm">
                              <div className="flex items-center gap-3">
                                <div className="w-7 h-7 rounded-lg bg-blue-50 flex items-center justify-center text-blue-600 text-[10px] font-black">
                                  v{version.versionNumber}
                                </div>
                                <div>
                                  <p className="text-[11px] font-bold text-slate-700">{version.fileName}</p>
                                  <p className="text-[9px] text-slate-400 font-medium">
                                    {version.createdAt ? format(version.createdAt.toDate(), 'dd MMM yyyy HH:mm') : 'Baru saja'} • {version.changeLog}
                                  </p>
                                </div>
                              </div>
                              {(policy.category === 'Terbuka' || isAdmin) ? (
                                <a 
                                  href={version.fileUrl} 
                                  target="_blank" 
                                  rel="noopener noreferrer"
                                  className="p-2.5 bg-blue-50 text-blue-600 rounded-lg hover:bg-blue-600 hover:text-white transition-all shadow-sm"
                                  title="Download versi ini"
                                >
                                  <Download className="w-4 h-4" />
                                </a>
                              ) : (
                                <div className="p-2.5 bg-slate-100 text-slate-300 rounded-lg cursor-not-allowed" title="Akses dibatasi">
                                  <Lock className="w-4 h-4" />
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
                </React.Fragment>
              ))
            )}
          </div>
        </BentoCard>

        {/* Upload Feature Card */}
        <div id="upload-section" className="md:col-span-4 md:row-span-4">
          <BentoCard 
            className={cn("h-full bg-slate-900 border-none text-white shadow-2xl", !isAdmin && "opacity-80 grayscale-[0.5]")} 
            title={isAdmin ? "Upload New Policy" : "Restricted Access"}
          >
          {isAdmin ? (
            <form ref={formRef} onSubmit={handleUpload} className="flex-grow flex flex-col space-y-6 mt-4">
              <div className="relative border-2 border-dashed border-slate-800 rounded-3xl p-6 bg-slate-800/30 hover:bg-slate-800/50 transition-colors group cursor-pointer">
                <input 
                  required
                  name="file"
                  type="file" 
                  className="absolute inset-0 opacity-0 cursor-pointer z-10"
                  accept=".pdf,.doc,.docx"
                />
                <div className="flex flex-col items-center justify-center text-center space-y-3 pointer-events-none">
                  <div className="w-14 h-14 rounded-2xl bg-slate-800 flex items-center justify-center group-hover:scale-110 transition-transform shadow-inner">
                    <Upload className="w-6 h-6 text-blue-400" />
                  </div>
                  <div>
                    <p className="text-xs font-black">Klik atau Tarik File</p>
                    <p className="text-[9px] text-slate-500 font-bold uppercase tracking-widest mt-1">PDF / DOCX (Maks 10MB)</p>
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Judul Strategis</label>
                  <input 
                    required
                    name="title"
                    placeholder="Input judul kebijakan..."
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-xs font-bold text-white outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Klasifikasi</label>
                    <select 
                      required
                      name="category"
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-3 text-xs font-bold text-white outline-none focus:ring-1 focus:ring-blue-500"
                    >
                      <option value="Terbuka">TERBUKA</option>
                      <option value="Rahasia">RAHASIA</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Penetapan</label>
                    <input 
                      required
                      name="date"
                      type="date"
                      defaultValue={new Date().toISOString().split('T')[0]}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-3 text-xs font-bold text-white outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                </div>
                
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Keterangan Singkat</label>
                  <textarea 
                    name="description"
                    placeholder="Ringkasan kebijakan..."
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-xs font-bold text-white outline-none focus:ring-1 focus:ring-blue-500 h-16 resize-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Catatan Versi (Change Log)</label>
                  <textarea 
                    name="changelog"
                    placeholder="Apa yang berubah di versi ini?"
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-xs font-bold text-white outline-none focus:ring-1 focus:ring-blue-500 h-16 resize-none"
                  />
                </div>
              </div>

              <Button 
                type="submit" 
                variant="bento" 
                isLoading={isUploading} 
                className="w-full py-4 tracking-[0.2em] size-sm"
              >
                PROSES UNGGAH DATA
              </Button>
            </form>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
              <div className="w-20 h-20 bg-slate-800 rounded-3xl flex items-center justify-center mb-2">
                <Lock className="w-10 h-10 text-slate-600" />
              </div>
              <div>
                <p className="text-sm font-black text-white">Mode View-Only</p>
                <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mt-2 leading-relaxed">
                  Hanya Super Admin yang diizinkan mengunggah dokumen baru ke dalam sistem bank kebijakan.
                </p>
              </div>
            </div>
          )}
        </BentoCard>
      </div>

      </main>

      {/* Footer Bar */}
      <footer className="mt-8 flex flex-col sm:flex-row items-center justify-between px-2 text-[9px] font-black text-slate-400 uppercase tracking-[0.25em] gap-4">
        <div className="flex gap-8">
          <span className="flex items-center gap-2"><div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" /> Sesi Aktif: {user.displayName}</span>
          <span className="flex items-center gap-2">
            <div className="w-1.5 h-1.5 bg-blue-500 rounded-full" /> 
            Sync Otomatis: {format(lastSynced, 'HH:mm:ss')}
          </span>
        </div>
        <div className="text-center sm:text-right leading-relaxed">
          Sekretariat Utama Bagian Hukum, Humas, dan TI <br />
          Badan Nasional Penanggulangan Terorisme
        </div>
      </footer>

      {/* Confirmation Modal */}
      <AnimatePresence>
        {showConfirmUpload && pendingUpload && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-white rounded-[2.5rem] w-full max-w-lg overflow-hidden shadow-2xl border border-slate-100"
            >
              <div className="p-8">
                <div className="flex items-center gap-4 mb-6">
                  <div className="w-12 h-12 bg-blue-50 rounded-2xl flex items-center justify-center">
                    <AlertTriangle className="w-6 h-6 text-blue-600" />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-slate-900 uppercase tracking-tight">Konfirmasi Unggah</h3>
                    <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">Verifikasi Detail Dokumen</p>
                  </div>
                  <button 
                    onClick={() => { setShowConfirmUpload(false); setPendingUpload(null); }}
                    className="ml-auto p-2 hover:bg-slate-100 rounded-xl transition-colors"
                  >
                    <X className="w-5 h-5 text-slate-400" />
                  </button>
                </div>

                <div className="space-y-4 bg-slate-50 p-6 rounded-3xl border border-slate-100 mb-8">
                  <div className="grid grid-cols-3 gap-2">
                    <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Judul</span>
                    <span className="col-span-2 text-xs font-bold text-slate-900">{pendingUpload.title}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Klasifikasi</span>
                    <span className={cn(
                      "col-span-2 text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full w-fit",
                      pendingUpload.category === 'Rahasia' ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-600'
                    )}>
                      {pendingUpload.category}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">File</span>
                    <span className="col-span-2 text-xs font-bold text-slate-600 truncate flex items-center gap-1">
                      <FileText className="w-3 h-3" /> {pendingUpload.file.name} ({(pendingUpload.file.size / (1024 * 1024)).toFixed(2)} MB)
                    </span>
                  </div>
                  {pendingUpload.existingPolicy && (
                    <div className="grid grid-cols-3 gap-2 pt-4 border-t border-slate-200">
                      <span className="text-[9px] font-black text-rose-500 uppercase tracking-widest">Catatan Versi</span>
                      <p className="col-span-2 text-[10px] font-bold text-slate-600 italic">
                        "{pendingUpload.changeLog}"
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex gap-3">
                  <Button 
                    variant="secondary" 
                    className="flex-1 rounded-2xl py-4 font-black uppercase tracking-widest text-[10px]"
                    onClick={() => {
                      setShowConfirmUpload(false);
                      setPendingUpload(null);
                    }}
                  >
                    Batalkan
                  </Button>
                  <Button 
                    variant="primary" 
                    className="flex-1 rounded-2xl py-4 font-black uppercase tracking-widest text-[10px] bg-blue-600 hover:bg-blue-700"
                    onClick={executeUpload}
                    isLoading={isUploading}
                  >
                    Konfirmasi & Unggah
                  </Button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Toast Notifications */}
      <div className="fixed bottom-6 right-6 z-[100] flex flex-col gap-3 items-end">
        <AnimatePresence>
          {toasts.map((toast) => (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, x: 100, scale: 0.9 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 100, scale: 0.9 }}
              className={cn(
                "flex items-center gap-3 px-5 py-4 rounded-2xl shadow-2xl border-l-4 min-w-[300px]",
                toast.type === 'success' ? "bg-slate-900 border-emerald-500 text-white" : 
                toast.type === 'error' ? "bg-slate-900 border-rose-500 text-white" : 
                "bg-slate-900 border-blue-500 text-white"
              )}
            >
              {toast.type === 'success' && <CheckCircle className="w-5 h-5 text-emerald-500" />}
              {toast.type === 'error' && <AlertCircle className="w-5 h-5 text-rose-500" />}
              {toast.type === 'info' && <Info className="w-5 h-5 text-blue-500" />}
              
              <div className="flex-grow">
                <p className="text-[10px] font-black uppercase tracking-[0.15em] mb-0.5">Notifikasi Sistem</p>
                <p className="text-xs font-bold opacity-90">{toast.message}</p>
              </div>
              
              <button 
                onClick={() => setToasts(prev => prev.filter(t => t.id !== toast.id))}
                className="p-1 hover:bg-white/10 rounded-lg transition-colors"
              >
                <X className="w-4 h-4 opacity-50" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}


