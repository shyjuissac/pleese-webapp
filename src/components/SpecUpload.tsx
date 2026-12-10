import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Upload, FileText, X, AlertCircle, Loader, File,
  Download, Trash2, RefreshCw, ChevronUp, ChevronDown, Eye, Sparkles,
  Camera, PenLine
} from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import { useToast } from './Toast';
import ExtractionReview from './ExtractionReview';
import PackagingPhotoCapture from './PackagingPhotoCapture';
import type { IngredientSpecDocument, IngredientAllergen, IngredientNutrition } from '../types/database';

const MAX_FILE_SIZE = 25 * 1024 * 1024;
const ALLOWED_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.tif', '.tiff', '.xlsx', '.xls', '.docx', '.doc'];
const BUCKET = 'spec-documents';

function detectDocumentType(fileName: string, mimeType: string): string {
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  if (mimeType.includes('pdf') || ext === 'pdf') return 'pdf';
  if (mimeType.includes('image') || ['png', 'jpg', 'jpeg', 'webp', 'tif', 'tiff', 'heic', 'heif'].includes(ext)) return 'image';
  if (mimeType.includes('excel') || ['xlsx', 'xls'].includes(ext)) return 'excel';
  if (mimeType.includes('word') || ['docx', 'doc'].includes(ext)) return 'word';
  return 'unknown';
}

function formatFileSize(bytes: number | null): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const STATUS_LABELS: Record<string, { label: string; class: string }> = {
  not_started: { label: 'Uploaded', class: 'bg-slate-100 text-slate-600' },
  processing: { label: 'Processing…', class: 'bg-blue-100 text-blue-700' },
  extracted: { label: 'Ready for review', class: 'bg-amber-100 text-amber-700' },
  partial: { label: 'Partially extracted', class: 'bg-orange-100 text-orange-700' },
  unreadable: { label: 'Unreadable', class: 'bg-rose-100 text-rose-700' },
  reviewed: { label: 'Reviewed & saved', class: 'bg-emerald-100 text-emerald-700' },
  failed: { label: 'Failed', class: 'bg-rose-100 text-rose-700' },
};

type AddMode = 'menu' | 'upload' | 'photos' | 'manual' | null;

interface Props {
  specId: string;
  supplierId?: string | null;
  uploaderName?: string;
  compact?: boolean;
  ingredientId?: string;
  onManualEntry?: () => void;
}

export default function SpecUpload({ specId, supplierId, uploaderName, compact, ingredientId, onManualEntry }: Props) {
  const toast = useToast();
  const [documents, setDocuments] = useState<IngredientSpecDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [showList, setShowList] = useState(!compact);
  const fileRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<IngredientSpecDocument | null>(null);
  const [extractionDoc, setExtractionDoc] = useState<IngredientSpecDocument | null>(null);
  const [allergens, setAllergens] = useState<IngredientAllergen[]>([]);
  const [nutrition, setNutrition] = useState<IngredientNutrition | null>(null);
  const [addMode, setAddMode] = useState<AddMode>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('ingredient_spec_documents')
      .select('*')
      .eq('spec_id', specId)
      .order('version_number', { ascending: false });
    if (error) setError(error.message);
    else setDocuments((data ?? []) as IngredientSpecDocument[]);
    setLoading(false);
  }, [specId]);

  useEffect(() => { load(); }, [load]);

  function validateFile(file: File): string | null {
    if (file.size > MAX_FILE_SIZE) return `File is ${(file.size / (1024 * 1024)).toFixed(1)} MB — maximum is 25 MB`;
    const ext = '.' + (file.name.toLowerCase().split('.').pop() ?? '');
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      return `Unsupported file type "${ext}". Allowed: PDF, PNG, JPG, WebP, TIFF, Excel, Word`;
    }
    return null;
  }

  async function handleUpload(file: File) {
    const validationError = validateFile(file);
    if (validationError) { toast.error('Cannot upload file', validationError); return; }

    setUploading(true);
    setProgress(0);
    setError(null);
    setAddMode(null);

    const docType = detectDocumentType(file.name, file.type);
    const versionNumber = (documents[0]?.version_number ?? 0) + 1;
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `${BUSINESS_ID}/${specId}/v${versionNumber}_${safeName}`;

    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(storagePath, file, { contentType: file.type || 'application/octet-stream', upsert: false });

    if (uploadError) {
      toast.error('Upload failed', uploadError.message.includes('already exists')
        ? 'A file with this name already exists. Rename and try again.'
        : uploadError.message);
      setUploading(false); setProgress(0); return;
    }

    setProgress(100);

    const { error: dbError } = await supabase
      .from('ingredient_spec_documents')
      .insert({
        spec_id: specId, business_id: BUSINESS_ID, supplier_id: supplierId ?? null,
        file_name: file.name, storage_path: storagePath, document_type: docType,
        file_size: file.size, mime_type: file.type || null,
        version_number: versionNumber, upload_status: 'uploaded',
        uploaded_by: uploaderName ?? null, extraction_status: 'not_started',
        source_type: 'supplier_spec',
      });

    if (dbError) {
      toast.error('Failed to record document', dbError.message);
      await supabase.storage.from(BUCKET).remove([storagePath]);
      setUploading(false); setProgress(0); return;
    }

    setUploading(false); setProgress(0);
    toast.success('Document uploaded', `${file.name} attached as version ${versionNumber}`);
    load();
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    handleUpload(file);
    if (fileRef.current) fileRef.current.value = '';
  }

  async function handleDelete(doc: IngredientSpecDocument) {
    if (!confirm(`Delete "${doc.file_name}"? This removes the document and its stored file.`)) return;
    await supabase.storage.from(BUCKET).remove([doc.storage_path]);
    const { error } = await supabase.from('ingredient_spec_documents').delete().eq('id', doc.id);
    if (error) toast.error('Failed to delete', error.message);
    else toast.success('Document deleted', doc.file_name);
    load();
  }

  async function handlePreview(doc: IngredientSpecDocument) {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(doc.storage_path, 3600);
    if (error || !data?.signedUrl) { toast.error('Could not open file', error?.message ?? 'Unknown error'); return; }
    setPreviewUrl(data.signedUrl);
    setPreviewDoc(doc);
  }

  async function handleDownload(doc: IngredientSpecDocument) {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(doc.storage_path, 3600);
    if (error || !data?.signedUrl) { toast.error('Could not download', error?.message ?? 'Unknown error'); return; }
    const a = document.createElement('a');
    a.href = data.signedUrl; a.download = doc.file_name; a.target = '_blank'; a.click();
  }

  async function openExtractionReview(doc: IngredientSpecDocument) {
    const [alRes, nuRes] = await Promise.all([
      supabase.from('ingredient_allergens').select('*').eq('spec_id', specId),
      supabase.from('ingredient_nutrition').select('*').eq('spec_id', specId).maybeSingle(),
    ]);
    setAllergens((alRes.data ?? []) as IngredientAllergen[]);
    setNutrition((nuRes.data ?? null) as IngredientNutrition | null);
    setExtractionDoc(doc);
  }

  return (
    <div className="space-y-3">
      {/* Add ingredient information — action menu */}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => setAddMode('upload')} className="btn-secondary h-9 px-3 text-sm">
          <Upload size={14} /> Upload specification
        </button>
        <button onClick={() => setAddMode('photos')} className="btn-secondary h-9 px-3 text-sm">
          <Camera size={14} /> Take packaging photos
        </button>
        {onManualEntry && (
          <button onClick={() => setAddMode('manual')} className="btn-secondary h-9 px-3 text-sm">
            <PenLine size={14} /> Enter manually
          </button>
        )}
      </div>

      {/* Upload zone (shown when upload mode active) */}
      {addMode === 'upload' && (
        <div
          className="border-2 border-dashed border-slate-200 rounded-xl p-4 text-center cursor-pointer hover:border-rose-300 hover:bg-rose-50/20 transition-colors"
          onClick={() => fileRef.current?.click()}
          onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); const file = e.dataTransfer.files[0]; if (file) handleUpload(file); }}
          role="button" tabIndex={0} aria-label="Upload specification document"
        >
          <input ref={fileRef} type="file" className="hidden" onChange={handleFileSelect}
            accept=".pdf,.png,.jpg,.jpeg,.webp,.tif,.tiff,.xlsx,.xls,.docx,.doc" />
          {uploading ? (
            <div className="py-2">
              <Loader size={20} className="mx-auto mb-2 text-rose-400 animate-spin" />
              <p className="text-sm font-medium text-slate-700">Uploading… {progress > 0 && `${progress}%`}</p>
            </div>
          ) : (
            <div className="py-1">
              <Upload size={20} className="mx-auto mb-1.5 text-slate-300" />
              <p className="text-sm font-medium text-slate-700">Drop spec document or click to browse</p>
              <p className="text-xs text-slate-400 mt-0.5">PDF, Excel, Word, images — max 25 MB</p>
              <button onClick={(e) => { e.stopPropagation(); setAddMode(null); }} className="text-xs text-slate-400 mt-2 hover:text-slate-600">Cancel</button>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
          <AlertCircle size={13} className="shrink-0 mt-0.5" /> {error}
        </div>
      )}

      {/* Document list */}
      {showList && (
        <div className="space-y-2">
          {loading && <p className="text-xs text-slate-400">Loading documents…</p>}
          {!loading && documents.length === 0 && (
            <p className="text-xs text-slate-400 text-center py-2">No documents or photos uploaded yet.</p>
          )}
          {documents.map((doc, i) => {
            const stStatus = STATUS_LABELS[doc.extraction_status] ?? STATUS_LABELS.not_started;
            const isPhoto = doc.source_type === 'packaging_photo';
            return (
              <div key={doc.id} className={`rounded-lg border p-3 ${i === 0 ? 'border-rose-200 bg-rose-50/30' : 'border-slate-200'}`}>
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                    {isPhoto ? <Camera size={15} className="text-violet-500" /> : <FileText size={15} className="text-slate-500" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-800 truncate">
                      {doc.file_name}
                      {i === 0 && documents.length > 1 && (
                        <span className="ml-2 text-[10px] font-bold text-rose-500 uppercase">Latest</span>
                      )}
                    </div>
                    <div className="text-xs text-slate-400">
                      v{doc.version_number} · {doc.document_type} · {formatFileSize(doc.file_size)}
                      {doc.uploaded_by && ` · ${doc.uploaded_by}`}
                      {' · '}{new Date(doc.uploaded_at).toLocaleDateString('en-GB')}
                    </div>
                    {/* Status badge */}
                    <div className="flex items-center gap-2 mt-1">
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${stStatus.class}`}>
                        {stStatus.label}
                      </span>
                      {doc.extraction_status === 'failed' && doc.extraction_error && (
                        <span className="text-[10px] text-rose-500 truncate max-w-[200px]" title={doc.extraction_error}>
                          {doc.extraction_error}
                        </span>
                      )}
                      {doc.extraction_status === 'unreadable' && doc.extraction_error && (
                        <span className="text-[10px] text-rose-500 truncate max-w-[200px]" title={doc.extraction_error}>
                          {doc.extraction_error}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {doc.extraction_status !== 'reviewed' && doc.extraction_status !== 'unreadable' && (
                      <button
                        onClick={() => openExtractionReview(doc)}
                        title={doc.extraction_status === 'extracted' || doc.extraction_status === 'partial' ? 'Review extraction' : 'Extract & review'}
                        aria-label="Extract or review"
                        className="btn-icon h-7 w-7 text-rose-500 hover:text-rose-600"
                      >
                        {doc.extraction_status === 'extracted' || doc.extraction_status === 'partial' ? <Eye size={13} /> : <Sparkles size={13} />}
                      </button>
                    )}
                    {doc.extraction_status === 'unreadable' && (
                      <button
                        onClick={() => openExtractionReview(doc)}
                        title="Retry extraction"
                        className="btn-icon h-7 w-7 text-rose-500"
                      >
                        <RefreshCw size={13} />
                      </button>
                    )}
                    {doc.extraction_status === 'reviewed' && (
                      <button
                        onClick={() => openExtractionReview(doc)}
                        title="View reviewed extraction"
                        className="btn-icon h-7 w-7"
                      >
                        <Eye size={13} />
                      </button>
                    )}
                    <button onClick={() => handlePreview(doc)} title="Preview" className="btn-icon h-7 w-7"><FileText size={13} /></button>
                    <button onClick={() => handleDownload(doc)} title="Download" className="btn-icon h-7 w-7"><Download size={13} /></button>
                    <button onClick={() => handleDelete(doc)} title="Delete" className="btn-icon h-7 w-7 hover:text-rose-600 hover:bg-rose-50"><Trash2 size={13} /></button>
                  </div>
                </div>
              </div>
            );
          })}
          {!loading && documents.length > 1 && (
            <p className="text-xs text-slate-400">{documents.length} versions on file. Previous versions are retained for audit.</p>
          )}
        </div>
      )}

      {compact && documents.length > 0 && (
        <button onClick={() => setShowList(s => !s)} className="text-xs text-slate-500 font-medium flex items-center gap-1">
          {showList ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          {documents.length} document{documents.length !== 1 ? 's' : ''}
        </button>
      )}

      {/* Simple preview modal */}
      {previewUrl && previewDoc && !extractionDoc && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-6"
          onClick={() => { setPreviewUrl(null); setPreviewDoc(null); }}>
          <div className="bg-white rounded-2xl max-w-4xl max-h-[90vh] w-full flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200">
              <div className="flex items-center gap-2 min-w-0">
                <File size={16} className="text-slate-400 shrink-0" />
                <span className="text-sm font-semibold text-slate-800 truncate">{previewDoc.file_name}</span>
                <span className="text-xs text-slate-400">v{previewDoc.version_number}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button onClick={() => handleDownload(previewDoc)} className="btn-secondary h-8 px-3 text-xs">
                  <Download size={12} /> Download
                </button>
                <button onClick={() => { setPreviewUrl(null); setPreviewDoc(null); }}
                  className="btn-icon" aria-label="Close preview"><X size={16} /></button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-slate-50">
              {previewDoc.document_type === 'image' ? (
                <img src={previewUrl} alt={previewDoc.file_name} className="max-w-full mx-auto" />
              ) : previewDoc.document_type === 'pdf' ? (
                <iframe src={previewUrl} title={previewDoc.file_name} className="w-full h-[80vh]" />
              ) : (
                <div className="p-12 text-center">
                  <File size={32} className="mx-auto mb-3 text-slate-300" />
                  <p className="text-sm text-slate-500 mb-3">Preview is not available for {previewDoc.document_type} files in the browser.</p>
                  <button onClick={() => handleDownload(previewDoc)} className="btn-primary">
                    <Download size={14} /> Download to view
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Packaging photo capture modal */}
      {addMode === 'photos' && (
        <PackagingPhotoCapture
          specId={specId}
          ingredientId={ingredientId}
          supplierId={supplierId}
          uploaderName={uploaderName}
          onPhotosUploaded={() => { load(); setAddMode(null); }}
          onClose={() => setAddMode(null)}
        />
      )}

      {/* Manual entry */}
      {addMode === 'manual' && onManualEntry && (
        <div className="card p-4 text-center">
          <PenLine size={24} className="mx-auto mb-2 text-slate-400" />
          <p className="text-sm text-slate-600 mb-3">Enter ingredient specification data manually.</p>
          <div className="flex gap-2 justify-center">
            <button onClick={() => { onManualEntry(); setAddMode(null); }} className="btn-primary h-8 px-4 text-sm">
              Open manual entry form
            </button>
            <button onClick={() => setAddMode(null)} className="btn-ghost h-8 px-3 text-sm">Cancel</button>
          </div>
        </div>
      )}

      {/* Extraction review modal */}
      {extractionDoc && (
        <ExtractionReview
          doc={extractionDoc}
          specId={specId}
          allergens={allergens}
          nutrition={nutrition}
          onSaved={() => { load(); setExtractionDoc(null); }}
          onClose={() => setExtractionDoc(null)}
        />
      )}
    </div>
  );
}
