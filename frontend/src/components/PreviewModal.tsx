import { X } from 'lucide-react';

interface PreviewModalProps {
  pdfUrl: string;
  onClose: () => void;
}

export function PreviewModal({ pdfUrl, onClose }: PreviewModalProps) {
  return (
    <div className="modal-backdrop">
      <div className="modal-box modal-wide">
        <div className="modal-header">
          <h2>1-Record Live Preview (With Stationery Background)</h2>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <iframe src={pdfUrl} title="Live Certificate Preview" className="preview-frame" />
      </div>
    </div>
  );
}