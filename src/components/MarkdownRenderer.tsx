import { memo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { parseMarkdownBlocks, tokenizeInline } from '../utils/markdown';
import { isSafeUrl } from '../utils/chatLogic';
import type { UiStrings } from '../utils/i18n';

interface MarkdownRendererProps {
  content: string;
  strings: UiStrings;
  isStreaming?: boolean;
}

const CodeBlock = memo(function CodeBlock({
  language,
  code,
  strings,
}: {
  language: string;
  code: string;
  strings: UiStrings;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may fail in restricted contexts
    }
  };

  return (
    <div
      dir="ltr"
      className="my-3 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-950 text-zinc-100 dark:border-zinc-800"
    >
      <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-400">
        <span className="font-mono">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? strings.codeCopied : strings.copyCode}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white whitespace-nowrap shrink-0"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? strings.codeCopied : strings.copyCode}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-4 text-sm leading-relaxed">
        <code className="font-mono">{code}</code>
      </pre>
    </div>
  );
});

function InlineText({ text }: { text: string }) {
  const tokens = tokenizeInline(text);
  return (
    <>
      {tokens.map((token, idx) => {
        switch (token.type) {
          case 'bold':
            return (
              <strong key={idx} className="font-semibold text-zinc-950 dark:text-white">
                {token.value}
              </strong>
            );
          case 'italic':
            return (
              <em key={idx} className="italic">
                {token.value}
              </em>
            );
          case 'code':
            return (
              <code
                key={idx}
                dir="ltr"
                className="rounded-md bg-zinc-200/80 px-1.5 py-0.5 font-mono text-[0.875em] text-zinc-900 dark:bg-zinc-800 dark:text-emerald-300"
              >
                {token.value}
              </code>
            );
          case 'link': {
            if (!isSafeUrl(token.href)) {
              return <span key={idx}>{token.label}</span>;
            }
            return (
              <a
                key={idx}
                href={token.href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-600 underline decoration-emerald-600/40 underline-offset-4 transition-colors hover:text-emerald-500 dark:text-emerald-400"
              >
                {token.label}
              </a>
            );
          }
          default:
            return <span key={idx}>{token.value}</span>;
        }
      })}
    </>
  );
}

export const MarkdownRenderer = memo(function MarkdownRenderer({
  content,
  strings,
}: MarkdownRendererProps) {
  const blocks = parseMarkdownBlocks(content);

  return (
    <div className="space-y-3 text-[15px] leading-7 text-zinc-900 dark:text-zinc-100">
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'heading': {
            const Tag = block.level === 1 ? 'h2' : block.level === 2 ? 'h3' : 'h4';
            const sizeClass =
              block.level === 1
                ? 'mt-5 text-xl font-bold text-zinc-950 dark:text-white animate-line-in'
                : block.level === 2
                  ? 'mt-4 text-lg font-semibold text-zinc-950 dark:text-white animate-line-in'
                  : 'mt-3 text-base font-semibold text-zinc-900 dark:text-zinc-100 animate-line-in';
            return (
              <Tag key={idx} className={sizeClass}>
                <InlineText text={block.text} />
              </Tag>
            );
          }
          case 'code':
            return (
              <div key={idx} className="animate-line-in">
                <CodeBlock language={block.language} code={block.code} strings={strings} />
              </div>
            );
          case 'blockquote':
            return (
              <blockquote
                key={idx}
                className="animate-line-in rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-300"
              >
                <InlineText text={block.text} />
              </blockquote>
            );
          case 'ul':
            return (
              <ul key={idx} className="list-disc space-y-1.5 ps-6">
                {block.items.map((item, i) => (
                  <li key={i} className="leading-7 animate-line-in">
                    <InlineText text={item} />
                  </li>
                ))}
              </ul>
            );
          case 'ol':
            return (
              <ol key={idx} className="list-decimal space-y-1.5 ps-6">
                {block.items.map((item, i) => (
                  <li key={i} className="leading-7 animate-line-in">
                    <InlineText text={item} />
                  </li>
                ))}
              </ol>
            );
          case 'table':
            return (
              <div
                key={idx}
                className="my-3 overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800 animate-line-in"
              >
                <table className="w-full border-collapse text-sm">
                  <thead className="bg-zinc-100 text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100">
                    <tr>
                      {block.headers.map((head, hIdx) => (
                        <th
                          key={hIdx}
                          className="border-b border-zinc-200 px-3.5 py-2.5 text-start font-semibold dark:border-zinc-800"
                        >
                          <InlineText text={head} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {block.rows.map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className="bg-white transition-colors hover:bg-zinc-50 dark:bg-zinc-950/60 dark:hover:bg-zinc-900/50"
                      >
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-3.5 py-2.5 text-zinc-700 dark:text-zinc-300">
                            <InlineText text={cell} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case 'hr':
            return <hr key={idx} className="my-4 border-zinc-200 dark:border-zinc-800 animate-line-in" />;
          case 'paragraph':
          default: {
            const lines = block.text.split('\n');
            return (
              <p key={idx} className="space-y-0.5 break-words leading-7">
                {lines.map((line, lIdx) => (
                  <span key={lIdx} className="block animate-line-in">
                    {line.length > 0 ? <InlineText text={line} /> : '\u00A0'}
                  </span>
                ))}
              </p>
            );
          }
        }
      })}
    </div>
  );
});
