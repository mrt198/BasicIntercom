import { useEffect, useMemo, useState } from 'react';
import { Copy, Check, Download, BookOpen, FileText, Search, X } from 'lucide-react';

type DocTab = 'manual' | 'readme';

export function DocsView() {
  const [activeDoc, setActiveDoc] = useState<DocTab>('manual');
  const [docs, setDocs] = useState<Record<DocTab, string>>({
    manual: '',
    readme: '',
  });
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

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

  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return { text: currentText, matchedCount: 0, totalSections: 0 };
    const sections = currentText.split(/\n(?=##\s)/);
    const matching = sections.filter((sec) => sec.toLowerCase().includes(q));
    return {
      text:
        matching.length > 0
          ? matching.join('\n\n')
          : `No sections in ${currentFilename} matched "${searchQuery.trim()}". Clear the search box to read the full document.`,
      matchedCount: matching.length,
      totalSections: sections.length,
    };
  }, [currentFilename, currentText, searchQuery]);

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
            User Manual &amp; Setup Documentation
          </h2>
          <p className="text-xs text-[#8e99a8] mt-1">
            Operator workflow guide, Meterbridge &amp; RBAC/LDAP reference, HTTPS Virtual Panel TLS setup, and SBC OS / AES67 requirements for Raspberry Pi 2/3/4/5 &amp; NanoPi NEO2.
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

      {/* Document selector tabs & section search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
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
            README &amp; SBC Setup (README.md)
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#64748b] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter sections (e.g. Pi 5, NanoPi, AES67, Solo)…"
              aria-label="Filter documentation sections"
              className="pl-8 pr-7 py-1.5 w-72 max-w-full rounded-md bg-[#12161b] border border-[#232a33] text-xs text-[#e6ecf2] placeholder:text-[#64748b] focus:outline-none focus:border-[#f59e0b]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear filter"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#64748b] hover:text-[#e6ecf2] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {searchQuery.trim() && (
            <span className="text-[11px] font-mono tabular-nums text-[#8e99a8] whitespace-nowrap">
              {filteredSections.matchedCount} / {filteredSections.totalSections} sections
            </span>
          )}
        </div>
      </div>

      <div className="bg-[#12161b] border border-[#232a33] rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-xs text-[#8e99a8]">Loading documentation…</div>
        ) : (
          <pre className="p-6 text-xs font-mono leading-relaxed text-[#d6e0ec] bg-[#0b0e11] whitespace-pre-wrap overflow-x-auto max-h-[72vh]">
            {filteredSections.text}
          </pre>
        )}
      </div>
    </div>
  );
}
