import { useState, useRef, useCallback } from 'react';
import {
  Camera, Upload, X, Trash2, RotateCw, Loader,
  Check, ImageIcon, AlertTriangle
} from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import { useToast } from './Toast';
import type { IngredientSpecDocument } from '../types/database';

interface Props {
  specId: string;
  ingredientId?: string;
  supplierId?: string | null;
  uploaderName?: string;
  onPhotosUploaded: (docs: IngredientSpecDocument[]) => void;
  onClose: () => void;
}

interface PendingPhoto {
  id: string;
  file: File;
  url: string;
  label: string;
  rotation: number;
}

const PHOTO_LABELS = [
  'Front of pack / product identity',
  'Ingredients and allergens',
  'Nutrition table',
  'Storage / preparation',
  'Barcode / supplier code',
  'Other',
];

const BUCKET = 'spec-documents';
const MAX_PHOTO_SIZE = 15 * 1024 * 1024;

export default function PackagingPhotoCapture({
  specId, ingredientId, supplierId, uploaderName, onPhotosUploaded, onClose,
}: Props) {
  const toast = useToast();
  const [pendingPhotos, setPendingPhotos] = useState<PendingPhoto[]>([]);
  const [uploading, setUploading] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);

  const addPhoto = useCallback((file: File, label: string) => {
    if (file.size > MAX_PHOTO_SIZE) {
      toast.error('Photo too large', `${(file.size / 1024 / 1024).toFixed(1)} MB exceeds 15 MB limit`);
      return;
    }
    const ext = file.name.toLowerCase().split('.').pop() ?? '';
    if (!['png', 'jpg', 'jpeg', 'webp', 'heic', 'heif'].includes(ext)) {
      if (ext === 'heic' || ext === 'heif') {
        toast.warning('HEIC format', 'HEIC photos may not be supported by all browsers. Consider converting to JPG if extraction fails.');
      } else {
        toast.error('Unsupported format', `.${ext} is not supported. Use JPG, PNG, or WebP.`);
        return;
      }
    }

    const url = URL.createObjectURL(file);
    const photo: PendingPhoto = {
      id: crypto.randomUUID(),
      file,
      url,
      label,
      rotation: 0,
    };
    setPendingPhotos(prev => {
      const updated = [...prev, photo];
      checkDuplicates(updated);
      return updated;
    });
  }, [toast]);

  function checkDuplicates(photos: PendingPhoto[]) {
    if (photos.length < 2) { setDuplicateWarning(null); return; }
    // Simple heuristic: same file name or same file size
    const seen = new Map<string, number>();
    for (const p of photos) {
      const key = `${p.file.name}_${p.file.size}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    const dupes = [...seen.entries()].filter(([, count]) => count > 1);
    if (dupes.length > 0) {
      setDuplicateWarning('Some photos appear to be duplicates (same name and size). Remove duplicates if they were added by mistake.');
    } else {
      // Check for potentially different products (very different file sizes might indicate different packs)
      const sizes = photos.map(p => p.file.size);
      const max = Math.max(...sizes);
      const min = Math.min(...sizes);
      if (max > min * 10 && photos.length > 1) {
        setDuplicateWarning('Photos vary significantly in size — they may show different products. Verify they all show the same item.');
      } else {
        setDuplicateWarning(null);
      }
    }
  }

  function handleCameraSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files) return;
    for (const file of Array.from(files)) {
      const labelIndex = pendingPhotos.length % PHOTO_LABELS.length;
      addPhoto(file, PHOTO_LABELS[labelIndex]);
    }
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  }

  function handleGallerySelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files) return;
    for (const file of Array.from(files)) {
      const labelIndex = pendingPhotos.length % PHOTO_LABELS.length;
      addPhoto(file, PHOTO_LABELS[labelIndex]);
    }
    if (galleryInputRef.current) galleryInputRef.current.value = '';
  }

  function removePhoto(id: string) {
    setPendingPhotos(prev => {
      const photo = prev.find(p => p.id === id);
      if (photo) URL.revokeObjectURL(photo.url);
      const updated = prev.filter(p => p.id !== id);
      checkDuplicates(updated);
      return updated;
    });
  }

  function rotatePhoto(id: string) {
    setPendingPhotos(prev => prev.map(p =>
      p.id === id ? { ...p, rotation: (p.rotation + 90) % 360 } : p
    ));
  }

  /** Apply rotation to a photo's image using canvas and return a new File */
  async function applyRotation(file: File, rotation: number): Promise<File> {
    if (rotation === 0) return file;
    const img = await loadImage(file);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    if (rotation === 90 || rotation === 270) {
      canvas.width = img.height;
      canvas.height = img.width;
    } else {
      canvas.width = img.width;
      canvas.height = img.height;
    }
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b ?? new Blob()), 'image/jpeg', 0.9)
    );
    return new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' });
  }

  function loadImage(file: File): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }

  function updateLabel(id: string, label: string) {
    setPendingPhotos(prev => prev.map(p => p.id === id ? { ...p, label } : p));
  }

  async function uploadAndExtract() {
    if (pendingPhotos.length === 0) return;
    setUploading(true);
    const uploadedDocs: IngredientSpecDocument[] = [];

    // Create capture session
    const { data: session, error: sessionErr } = await supabase
      .from('capture_sessions')
      .insert({
        business_id: BUSINESS_ID,
        ingredient_id: ingredientId ?? null,
        spec_id: specId,
        supplier_id: supplierId ?? null,
        session_label: 'Packaging photos',
        photo_count: pendingPhotos.length,
        status: 'captured',
      })
      .select()
      .maybeSingle();

    if (sessionErr || !session) {
      toast.error('Failed to create photo session', sessionErr?.message);
      setUploading(false);
      return;
    }

    const sessionId = session.id;
    const baseVersion = Date.now();

    for (let i = 0; i < pendingPhotos.length; i++) {
      const photo = pendingPhotos[i];
      const rotatedFile = await applyRotation(photo.file, photo.rotation);
      const safeName = rotatedFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `${BUSINESS_ID}/${specId}/photo_${baseVersion}_${i}_${safeName}`;

      const { error: uploadError } = await supabase.storage
        .from(BUCKET)
        .upload(storagePath, rotatedFile, {
          contentType: rotatedFile.type || 'image/jpeg',
          upsert: false,
        });

      if (uploadError) {
        toast.error(`Upload failed for ${photo.file.name}`, uploadError.message);
        continue;
      }

      const { data: docRecord, error: dbError } = await supabase
        .from('ingredient_spec_documents')
        .insert({
          spec_id: specId,
          business_id: BUSINESS_ID,
          supplier_id: supplierId ?? null,
          file_name: `[${photo.label}] ${rotatedFile.name}`,
          storage_path: storagePath,
          document_type: 'image',
          file_size: rotatedFile.size,
          mime_type: rotatedFile.type || 'image/jpeg',
          version_number: i + 1,
          upload_status: 'uploaded',
          uploaded_by: uploaderName ?? null,
          source_type: 'packaging_photo',
          capture_session_id: sessionId,
          page_count: pendingPhotos.length,
          extraction_status: 'not_started',
        })
        .select()
        .maybeSingle();

      if (dbError || !docRecord) {
        toast.error(`Failed to record ${photo.file.name}`, dbError?.message);
        await supabase.storage.from(BUCKET).remove([storagePath]);
        continue;
      }

      uploadedDocs.push(docRecord as IngredientSpecDocument);
    }

    // Update session status
    await supabase.from('capture_sessions').update({
      status: 'extracted',
      photo_count: uploadedDocs.length,
      updated_at: new Date().toISOString(),
    }).eq('id', sessionId);

    // Clean up object URLs
    pendingPhotos.forEach(p => URL.revokeObjectURL(p.url));

    setUploading(false);
    if (uploadedDocs.length > 0) {
      toast.success('Photos uploaded', `${uploadedDocs.length} photo${uploadedDocs.length !== 1 ? 's' : ''} ready for extraction.`);
      onPhotosUploaded(uploadedDocs);
    } else {
      toast.error('Upload failed', 'No photos were uploaded successfully.');
    }
  }

  return (
    <div className="fixed inset-0 bg-slate-900/80 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2">
            <Camera size={18} className="text-rose-400" />
            <span className="text-sm font-semibold text-slate-800">Packaging photos</span>
            <span className="text-xs text-slate-400">({pendingPhotos.length})</span>
          </div>
          <button onClick={() => { pendingPhotos.forEach(p => URL.revokeObjectURL(p.url)); onClose(); }}
            className="btn-icon" aria-label="Close"><X size={16} /></button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto scrollbar-thin p-5 space-y-4">
          {/* Guidance */}
          <div className="card p-3 bg-blue-50 border-blue-200">
            <p className="text-xs text-blue-800">
              Photograph the full ingredients list and nutrition table. Avoid glare and keep the text sharp.
              Take multiple photos to capture: front of pack, ingredients/allergens, nutrition table, storage info, and barcode.
            </p>
          </div>

          {/* Capture buttons */}
          <div className="flex gap-3">
            <button
              onClick={() => cameraInputRef.current?.click()}
              className="flex-1 btn-primary h-12 text-sm font-semibold rounded-xl"
            >
              <Camera size={18} /> Take photo
            </button>
            <button
              onClick={() => galleryInputRef.current?.click()}
              className="flex-1 btn-secondary h-12 text-sm font-semibold rounded-xl"
            >
              <Upload size={18} /> Upload from gallery
            </button>
          </div>

          {/* Hidden inputs */}
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            className="hidden"
            onChange={handleCameraSelect}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleGallerySelect}
          />

          {/* Duplicate warning */}
          {duplicateWarning && (
            <div className="card p-3 bg-amber-50 border-amber-200">
              <div className="flex items-start gap-2">
                <AlertTriangle size={14} className="text-amber-600 shrink-0 mt-0.5" />
                <p className="text-xs text-amber-800">{duplicateWarning}</p>
              </div>
            </div>
          )}

          {/* Pending photos */}
          {pendingPhotos.length > 0 && (
            <div className="space-y-3">
              <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                Photos in this session
              </div>
              {pendingPhotos.map((photo, i) => (
                <div key={photo.id} className="card p-3 flex gap-3">
                  <img
                    src={photo.url}
                    alt={photo.label}
                    className="w-20 h-20 rounded-lg object-cover shrink-0 border border-slate-200"
                    style={{ transform: `rotate(${photo.rotation}deg)` }}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-bold text-slate-400">Photo {i + 1}</span>
                      <select
                        className="select text-xs flex-1"
                        value={photo.label}
                        onChange={e => updateLabel(photo.id, e.target.value)}
                      >
                        {PHOTO_LABELS.map(l => <option key={l} value={l}>{l}</option>)}
                      </select>
                    </div>
                    <div className="text-xs text-slate-500 truncate">{photo.file.name}</div>
                    <div className="text-xs text-slate-400">{(photo.file.size / 1024 / 1024).toFixed(1)} MB</div>
                    <div className="flex gap-2 mt-2">
                      <button onClick={() => rotatePhoto(photo.id)} className="text-xs text-slate-500 flex items-center gap-1 hover:text-slate-700">
                        <RotateCw size={12} /> Rotate ({photo.rotation}°)
                      </button>
                      <button onClick={() => removePhoto(photo.id)} className="text-xs text-rose-500 flex items-center gap-1 hover:text-rose-700">
                        <Trash2 size={12} /> Remove
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {pendingPhotos.length === 0 && (
            <div className="text-center py-8 text-slate-400">
              <ImageIcon size={32} className="mx-auto mb-2 text-slate-300" />
              <p className="text-sm">No photos yet. Use the camera or gallery button above to add packaging photos.</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center gap-2 px-5 py-3 border-t border-slate-200 shrink-0">
          <button
            onClick={uploadAndExtract}
            disabled={uploading || pendingPhotos.length === 0}
            className="btn-primary h-9 px-4 text-sm"
          >
            {uploading ? <><Loader size={13} className="animate-spin" /> Uploading…</> : <><Check size={14} /> Upload {pendingPhotos.length} photo{pendingPhotos.length !== 1 ? 's' : ''}</>}
          </button>
          <button
            onClick={() => { pendingPhotos.forEach(p => URL.revokeObjectURL(p.url)); onClose(); }}
            className="btn-ghost h-9 px-3 text-sm ml-auto"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
