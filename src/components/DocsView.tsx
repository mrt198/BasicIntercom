import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Check, Download, BookOpen, FileText, Search, X, Code2, Eye, Maximize2, Monitor, ShieldCheck } from 'lucide-react';

export type DocTab = 'manual' | 'panels' | 'remote-access' | 'readme';
type ViewMode = 'rendered' | 'raw';

function resolveDocImageUrl(rawUrl: string): string {
  const cleaned = rawUrl.trim();
  if (cleaned.startsWith('http://') || cleaned.startsWith('https://') || cleaned.startsWith('/')) {
    return cleaned;
  }
  if (cleaned.startsWith('public/')) {
    return '/' + cleaned.slice('public/'.length);
  }
  return '/' + cleaned.replace(/^\.\//, '');
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const tok = match[0];
    if (tok.startsWith('`') && tok.endsWith('`')) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${i++}`}
          className="px-1.5 py-0.5 rounded bg-[#161c24] border border-[#252e3a] font-mono text-[11px] text-[#fbbf24]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    } else if (tok.startsWith('**') && tok.endsWith('**')) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${i++}`} className="font-semibold text-[#f3f6fa]">
          {tok.slice(2, -2)}
        </strong>
      );
    } else if (tok.startsWith('[')) {
      const m = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (m) {
        const href = m[2];
        const isExternal = href.startsWith('http://') || href.startsWith('https://');
        nodes.push(
          <a
            key={`${keyPrefix}-a-${i++}`}
            href={href}
            target={isExternal ? '_blank' : undefined}
            rel={isExternal ? 'noreferrer' : undefined}
            className="text-[#f59e0b] hover:underline"
          >
            {m[1]}
          </a>
        );
      } else {
        nodes.push(tok);
      }
    }
    lastIndex = match.index + tok.length;
  }
  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function MarkdownView({
  markdown,
  onOpenImage,
}: {
  markdown: string;
  onOpenImage: (src: string, alt: string) => void;
}) {
  const blocks = useMemo(() => {
    const lines = markdown.replace(/\r\n/g, '\n').split('\n');
    const out: React.ReactNode[] = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // Fenced code block
      if (line.trim().startsWith('```')) {
        const lang = line.trim().slice(3).trim();
        const codeLines: string[] = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i++;
        }
        i++; // skip closing ```
        out.push(
          <div key={`code-${i}`} className="my-3 rounded-lg border border-[#232a33] bg-[#0b0e11] overflow-hidden">
            {lang && (
              <div className="px-3 py-1.5 border-b border-[#1c232d] bg-[#12161b] font-mono text-[10px] uppercase tracking-wider text-[#64748b]">
                {lang}
              </div>
            )}
            <pre className="p-3.5 text-[11.5px] font-mono leading-relaxed text-[#d6e0ec] overflow-x-auto">
              {codeLines.join('\n')}
            </pre>
          </div>
        );
        continue;
      }

      // Blank line
      if (!line.trim()) {
        i++;
        continue;
      }

      // Horizontal rule
      if (/^---+$/.test(line.trim())) {
        out.push(<hr key={`hr-${i}`} className="my-5 border-[#232a33]" />);
        i++;
        continue;
      }

      // Standalone Markdown image: ![alt](url)
      const imgMatch = line.trim().match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
      if (imgMatch) {
        const alt = imgMatch[1] || 'Documentation screenshot';
        const src = resolveDocImageUrl(imgMatch[2]);
        out.push(
          <figure
            key={`img-${i}`}
            className="my-5 rounded-lg border border-[#2b333e] bg-[#0b0e11] overflow-hidden"
          >
            <button
              type="button"
              onClick={() => onOpenImage(src, alt)}
              className="group relative block w-full text-left cursor-zoom-in"
              title="Click to enlarge screenshot"
            >
              <img
                src={src}
                alt={alt}
                referrerPolicy="no-referrer"
                className="w-full h-auto block"
              />
              <span className="absolute top-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1 px-2 py-1 rounded bg-[#0b0e11]/90 border border-[#2b333e] text-[10px] font-mono text-[#e6ecf2]">
                <Maximize2 className="w-3 h-3 text-[#f59e0b]" />
                Enlarge
              </span>
            </button>
            {alt && (
              <figcaption className="px-3.5 py-2 border-t border-[#1e2530] bg-[#12161b] text-[11px] text-[#94a3b8] font-medium">
                {alt}
              </figcaption>
            )}
          </figure>
        );
        i++;
        continue;
      }

      // Headings
      const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        const level = hMatch[1].length;
        const text = hMatch[2].trim();
        const slug = text.toLowerCase().replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-');
        if (level === 1) {
          out.push(
            <h1 key={`h-${i}`} id={slug} className="font-display text-2xl font-bold text-[#f8fafc] mb-3 mt-1">
              {renderInline(text, `h-${i}`)}
            </h1>
          );
        } else if (level === 2) {
          out.push(
            <h2
              key={`h-${i}`}
              id={slug}
              className="font-display text-base font-semibold text-[#f3f6fa] mt-7 mb-2.5 pb-1.5 border-b border-[#232a33]"
            >
              {renderInline(text, `h-${i}`)}
            </h2>
          );
        } else if (level === 3) {
          out.push(
            <h3 key={`h-${i}`} id={slug} className="font-display text-sm font-semibold text-[#fbbf24] mt-5 mb-2">
              {renderInline(text, `h-${i}`)}
            </h3>
          );
        } else {
          out.push(
            <h4 key={`h-${i}`} id={slug} className="text-xs font-semibold text-[#e2e8f0] mt-4 mb-1.5">
              {renderInline(text, `h-${i}`)}
            </h4>
          );
        }
        i++;
        continue;
      }

      // Markdown table
      if (line.trim().startsWith('|') && i + 1 < lines.length && /^\|\s*[-:]+/.test(lines[i + 1].trim())) {
        const splitRow = (row: string) =>
          row
            .trim()
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map((c) => c.trim());
        const headers = splitRow(line);
        i += 2; // skip header + separator
        const rows: string[][] = [];
        while (i < lines.length && lines[i].trim().startsWith('|')) {
          rows.push(splitRow(lines[i]));
          i++;
        }
        out.push(
          <div key={`tbl-${i}`} className="my-4 overflow-x-auto rounded-lg border border-[#232a33]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#151b23] border-b border-[#232a33]">
                  {headers.map((h, hi) => (
                    <th key={hi} className="px-3 py-2 font-semibold text-[#e6ecf2] whitespace-nowrap">
                      {renderInline(h, `th-${i}-${hi}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, ri) => (
                  <tr key={ri} className="border-b border-[#1b222c] last:border-0 bg-[#0d1116]">
                    {r.map((cell, ci) => (
                      <td key={ci} className="px-3 py-2 text-[#c8d3e0] align-top leading-relaxed">
                        {renderInline(cell, `td-${i}-${ri}-${ci}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }

      // Unordered or ordered list
      if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
        const isOrdered = /^\s*\d+\.\s+/.test(line);
        const items: string[] = [];
        while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, ''));
          i++;
        }
        const ListTag = isOrdered ? 'ol' : 'ul';
        out.push(
          <ListTag
            key={`list-${i}`}
            className={`my-2.5 pl-5 space-y-1.5 text-xs text-[#cbd5e1] leading-relaxed ${
              isOrdered ? 'list-decimal' : 'list-disc'
            }`}
          >
            {items.map((item, li) => (
              <li key={li}>{renderInline(item, `li-${i}-${li}`)}</li>
            ))}
          </ListTag>
        );
        continue;
      }

      // Paragraph
      const paraLines: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !lines[i].trim().startsWith('#') &&
        !lines[i].trim().startsWith('```') &&
        !lines[i].trim().startsWith('![') &&
        !lines[i].trim().startsWith('|') &&
        !/^---+$/.test(lines[i].trim()) &&
        !/^\s*([-*]|\d+\.)\s+/.test(lines[i])
      ) {
        paraLines.push(lines[i]);
        i++;
      }
      out.push(
        <p key={`p-${i}`} className="my-2.5 text-xs text-[#cbd5e1] leading-relaxed">
          {renderInline(paraLines.join(' '), `p-${i}`)}
        </p>
      );
    }

    return out;
  }, [markdown, onOpenImage]);

  return <div>{blocks}</div>;
}

export function DocsView({ initialDoc }: { initialDoc?: DocTab } = {}) {
  const [activeDoc, setActiveDoc] = useState<DocTab>(initialDoc || 'manual');
  const [viewMode, setViewMode] = useState<ViewMode>('rendered');
  const [docs, setDocs] = useState<Record<DocTab, string>>({
    manual: '',
    panels: '',
    'remote-access': '',
    readme: '',
  });
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [lightboxImg, setLightboxImg] = useState<{ src: string; alt: string } | null>(null);

  useEffect(() => {
    if (initialDoc) {
      setActiveDoc(initialDoc);
    }
  }, [initialDoc]);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      fetch('/api/manual').then((r) =>
        r.ok ? r.text() : 'Could not load USER_MANUAL.md from server.'
      ),
      fetch('/api/panels-doc').then((r) =>
        r.ok ? r.text() : 'Could not load PANELS.md from server.'
      ),
      fetch('/api/remote-access-doc').then((r) =>
        r.ok ? r.text() : 'Could not load REMOTE_ACCESS.md from server.'
      ),
      fetch('/api/readme').then((r) =>
        r.ok ? r.text() : 'Could not load README.md from server.'
      ),
    ])
      .then(([manualText, panelsText, remoteText, readmeText]) => {
        if (!mounted) return;
        setDocs({
          manual: manualText,
          panels: panelsText,
          'remote-access': remoteText,
          readme: readmeText,
        });
      })
      .catch(() => {
        if (!mounted) return;
        setDocs({
          manual: 'Could not load USER_MANUAL.md from server.',
          panels: 'Could not load PANELS.md from server.',
          'remote-access': 'Could not load REMOTE_ACCESS.md from server.',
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
  const currentFilename =
    activeDoc === 'manual'
      ? 'USER_MANUAL.md'
      : activeDoc === 'panels'
      ? 'PANELS.md'
      : activeDoc === 'remote-access'
      ? 'REMOTE_ACCESS.md'
      : 'README.md';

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
              Illustrated operator manual, panel hardware guide, remote access &amp; tunnel setup guide, and quick-start README.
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

        {/* Document selector tabs, view mode & section search */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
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
                User Manual
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveDoc('panels');
                  setCopied(false);
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  activeDoc === 'panels'
                    ? 'bg-[#1a212a] text-[#f8fafc]'
                    : 'text-[#8e99a8] hover:text-[#e6ecf2]'
                }`}
              >
                <Monitor className={`w-3.5 h-3.5 ${activeDoc === 'panels' ? 'text-[#f59e0b]' : ''}`} />
                Panels Guide
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveDoc('remote-access');
                  setCopied(false);
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  activeDoc === 'remote-access'
                    ? 'bg-[#1a212a] text-[#f8fafc]'
                    : 'text-[#8e99a8] hover:text-[#e6ecf2]'
                }`}
              >
                <ShieldCheck className={`w-3.5 h-3.5 ${activeDoc === 'remote-access' ? 'text-[#f59e0b]' : ''}`} />
                Remote Access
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
                README
              </button>
            </div>

          <div className="flex items-center gap-1 p-1 bg-[#12161b] border border-[#232a33] rounded-md w-fit">
            <button
              type="button"
              onClick={() => setViewMode('rendered')}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                viewMode === 'rendered'
                  ? 'bg-[#1a212a] text-[#f8fafc]'
                  : 'text-[#8e99a8] hover:text-[#e6ecf2]'
              }`}
            >
              <Eye className="w-3.5 h-3.5 text-[#f59e0b]" />
              Rendered
            </button>
            <button
              type="button"
              onClick={() => setViewMode('raw')}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                viewMode === 'raw'
                  ? 'bg-[#1a212a] text-[#f8fafc]'
                  : 'text-[#8e99a8] hover:text-[#e6ecf2]'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              Markdown
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#64748b] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter sections (e.g. Cloudflare, Tailscale, coturn, Pi 5)…"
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
        ) : viewMode === 'rendered' ? (
          <div className="p-6 md:p-8 bg-[#0f1318] max-h-[75vh] overflow-y-auto">
            <div className="max-w-4xl mx-auto">
              <MarkdownView
                markdown={filteredSections.text}
                onOpenImage={(src, alt) => setLightboxImg({ src, alt })}
              />
            </div>
          </div>
        ) : (
          <pre className="p-6 text-xs font-mono leading-relaxed text-[#d6e0ec] bg-[#0b0e11] whitespace-pre-wrap overflow-x-auto max-h-[72vh]">
            {filteredSections.text}
          </pre>
        )}
      </div>

      {lightboxImg && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxImg(null)}
        >
          <div
            className="relative max-w-6xl w-full rounded-lg border border-[#2b333e] bg-[#0b0e11] overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#232a33] bg-[#12161b]">
              <span className="text-xs font-medium text-[#e6ecf2]">{lightboxImg.alt}</span>
              <button
                type="button"
                onClick={() => setLightboxImg(null)}
                aria-label="Close screenshot"
                className="p-1 rounded hover:bg-[#1a212a] text-[#8e99a8] hover:text-[#f8fafc] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-[#0b0e11]">
              <img
                src={lightboxImg.src}
                alt={lightboxImg.alt}
                referrerPolicy="no-referrer"
                className="w-full h-auto rounded border border-[#1c232d]"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
