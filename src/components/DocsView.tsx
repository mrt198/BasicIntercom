import { useEffect, useState } from 'react';
import { Copy, Check, Download, BookOpen, FileText } from 'lucide-react';

type DocTab = 'manual' | 'readme';

export function DocsView() {
  const [activeDoc, setActiveDoc] = useState<DocTab>('manual');
  const [docs, setDocs] = useState<Record<DocTab, string>>({
    manual: '',
    readme: '',
  });
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      fetch('/api/manual').then((r) =>
        r.ok ? r.text() : 'Could not load USER_MANUAL.md from server.'
      ),
      fetch('/api/readme').then((r) =>
        r.ok ? r.text() : 'Could not load README.md from server.'
      ),
    ])
      .then(([manualText, readmeText]) => {
        if (!mounted) return;
        setDocs({ manual: manualText, readme: readmeText });
      })
      .catch(() => {
        if (!mounted) return;
        setDocs({
          manual: 'Could not load USER_MANUAL.md from server.',
          readme: 'Could not load README.md from server.',
        });
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const currentText = docs[activeDoc];
  const currentFilename = activeDoc === 'manual' ? 'USER_MANUAL.md' : 'README.md';

  const handleCopy = async () => {
    await navigator.clipboard.writeText(currentText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleDownload = () => {
    const blob = new Blob([currentText], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = currentFilename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#f3f6fa]">
            User Manual & Setup Documentation
          </h2>
          <p className="text-xs text-[#8e99a8] mt-1">
            Operator workflow manual for day-to-day intercom use plus the full Linux installation, AES67, hardware controller, DSP, and security README.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#12161b] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#f59e0b] whitespace-nowrap cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#22c55e]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy Markdown'}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#f59e0b] text-[#0b0e11] text-xs font-semibold hover:bg-[#fbbf24] whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download {currentFilename}
          </button>
        </div>
      </div>

      {/* Document selector tabs */}
      <div className="flex items-center gap-1 p-1 bg-[#12161b] border border-[#232a33] rounded-md w-fit">
        <button
          type="button"
          onClick={() => {
            setActiveDoc('manual');
            setCopied(false);
          }}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
            activeDoc === 'manual'
              ? 'bg-[#1a212a] text-[#f8fafc]'
              : 'text-[#8e99a8] hover:text-[#e6ecf2]'
          }`}
        >
          <BookOpen className={`w-3.5 h-3.5 ${activeDoc === 'manual' ? 'text-[#f59e0b]' : ''}`} />
          User Manual (USER_MANUAL.md)
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveDoc('readme');
            setCopied(false);
          }}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
            activeDoc === 'readme'
              ? 'bg-[#1a212a] text-[#f8fafc]'
              : 'text-[#8e99a8] hover:text-[#e6ecf2]'
          }`}
        >
          <FileText className={`w-3.5 h-3.5 ${activeDoc === 'readme' ? 'text-[#f59e0b]' : ''}`} />
          README & Install Guide (README.md)
        </button>
      </div>

      <div className="bg-[#12161b] border border-[#232a33] rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-xs text-[#8e99a8]">Loading documentation…</div>
        ) : (
          <pre className="p-6 text-xs font-mono leading-relaxed text-[#d6e0ec] bg-[#0b0e11] whitespace-pre-wrap overflow-x-auto max-h-[72vh]">
            {currentText}
          </pre>
        )}
      </div>
    </div>
  );
}
