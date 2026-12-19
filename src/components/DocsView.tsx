import { useEffect, useState } from 'react';
import { Copy, Check, Download } from 'lucide-react';

export function DocsView() {
  const [markdown, setMarkdown] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch('/api/readme')
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error('Could not load README.md'))))
      .then((text) => setMarkdown(text))
      .catch(() => setMarkdown('Could not load README.md from server.'))
      .finally(() => setLoading(false));
  }, []);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(markdown);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleDownload = () => {
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'README.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#f3f6fa]">
            Documentation & Setup Guide (README.md)
          </h2>
          <p className="text-xs text-[#8e99a8] mt-1">
            Complete installation instructions for the Linux core engine, SAP & Ravenna announcements, virtual panels, 4-wire ports, hardware controllers, and system benchmark tool.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => void handleCopy()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#12161b] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#f59e0b] cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#22c55e]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy Markdown'}
          </button>
          <button
            onClick={handleDownload}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#f59e0b] text-[#0b0e11] text-xs font-semibold hover:bg-[#fbbf24] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download README.md
          </button>
        </div>
      </div>

      <div className="bg-[#12161b] border border-[#232a33] rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-xs text-[#8e99a8]">Loading README.md…</div>
        ) : (
          <pre className="p-6 text-xs font-mono leading-relaxed text-[#d6e0ec] bg-[#0b0e11] whitespace-pre-wrap overflow-x-auto max-h-[72vh]">
            {markdown}
          </pre>
        )}
      </div>
    </div>
  );
}
