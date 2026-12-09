"use client";

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import rehypeSlug from 'rehype-slug';
import { FaArrowLeft, FaBan, FaExclamationCircle, FaExclamationTriangle, FaGithub, FaInfoCircle, FaLightbulb, FaStar } from 'react-icons/fa';
import clsx from 'clsx';
import { customMdxComponents } from '@/app/components/Mdx/customComponents';
import ViewCounter from './ViewCounter';
import LanguageToggle from './LanguageToggle';
import { BilingualRepository } from '@/app/utils/github';
import rehypeGithubAlerts, { ALERT_TYPES, type AlertType } from '@/app/utils/rehype-github-alerts';

// GitHub alert boxes: visible title per language, decorative icon, colors with AA contrast on the dark theme.
const ALERTS: Record<AlertType, { es: string; en: string; Icon: typeof FaInfoCircle; color: string }> = {
  note: { es: 'Nota', en: 'Note', Icon: FaInfoCircle, color: 'border-blue-400 text-blue-300' },
  tip: { es: 'Consejo', en: 'Tip', Icon: FaLightbulb, color: 'border-green-400 text-green-300' },
  important: { es: 'Importante', en: 'Important', Icon: FaExclamationCircle, color: 'border-purple-400 text-purple-300' },
  warning: { es: 'Advertencia', en: 'Warning', Icon: FaExclamationTriangle, color: 'border-yellow-400 text-yellow-300' },
  caution: { es: 'Precaución', en: 'Caution', Icon: FaBan, color: 'border-red-400 text-red-300' },
};

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * A link written relative to the repository (`NOTICE`, `./docs/x.md`, `/LICENSE`) points to the file on
 * GitHub; on this site it would be a 404. Anchors, absolute URLs and other schemes stay as they are.
 */
export const readmeHref = (href: string | undefined, owner: string, repo: string, branch: string): string | undefined => {
  if (!href || href.startsWith('#') || href.startsWith('//') || HAS_SCHEME.test(href)) return href;
  const base = `https://github.com/${owner}/${encodeURIComponent(repo)}/blob/${encodeURIComponent(branch)}/`;
  try {
    const resolved = new URL(href.startsWith('/') ? href.slice(1) : href, base).href;
    // `../` cannot climb above the repository root (it would leave the branch).
    return resolved.startsWith(base) ? resolved : new URL(href.replace(/^(\.?\.\/)+/, ''), base).href;
  } catch {
    return href;
  }
};

interface RepositoryDetailsClientProps {
  repoDetails: BilingualRepository;
  initialViews: number;
}

const REPO_OWNER = process.env.NEXT_PUBLIC_GITHUB_REPO_OWNER || 'editech-dev';

export default function RepositoryDetailsClient({ repoDetails, initialViews }: RepositoryDetailsClientProps) {
  const [language, setLanguage] = useState<'es' | 'en'>('en');
  const [isClient, setIsClient] = useState(false);

  useEffect(() => {
    setIsClient(true);
    // Detect preferred language:
    const storedLang = localStorage.getItem('preferred-language');
    if (storedLang === 'es' || storedLang === 'en') {
      setLanguage(storedLang);
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.language) {
      const browserLang = navigator.language.toLowerCase();
      if (browserLang.startsWith('es')) {
        setLanguage('es');
        return;
      }
    }
    setLanguage('en');
  }, []);

  const handleLanguageChange = (lang: 'es' | 'en') => {
    setLanguage(lang);
    localStorage.setItem('preferred-language', lang);
    window.dispatchEvent(new CustomEvent('languageChange', { detail: lang }));
  };

  useEffect(() => {
    const handleSync = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail === 'es' || detail === 'en') {
        setLanguage(detail);
      }
    };
    window.addEventListener('languageChange', handleSync);
    return () => window.removeEventListener('languageChange', handleSync);
  }, []);

  // Relative images and links of the README resolve against the repository's real default branch.
  const branch = repoDetails.default_branch || 'main';

  // README components are memoized: recreating them on every render (e.g. when the view count arrives) would make
  // React remount the whole README and lose the focus inside it.
  const componentsForRender = useMemo(() => {
    // Image component replacement for relative paths inside README
    // `node` (react-markdown's syntax tree) is dropped so it never reaches the DOM.
    const ImageComponent = ({ className, alt, src, ...rest }: React.ImgHTMLAttributes<HTMLImageElement> & { node?: unknown }) => {
      const props = { ...rest };
      delete props.node;
      const defaultBranch = branch;
      let finalSrc = src;

      if (typeof src === 'string' && REPO_OWNER && repoDetails.name && !src.startsWith('http://') && !src.startsWith('https://')) {
        const baseUrl = `https://raw.githubusercontent.com/${REPO_OWNER}/${repoDetails.name}/${defaultBranch}/`;
        try {
          const relativePath = src.startsWith('/') ? src.substring(1) : src;
          finalSrc = new URL(relativePath, baseUrl).href;
        } catch (e) {
          console.error(`Error constructing URL for relative image src "${src}"`, e);
          finalSrc = '#error-constructing-image-url';
        }
      }

      const baseImageClasses = "rounded-md border border-zinc-700 my-4 max-w-full h-auto";

      return (
        <img
          src={finalSrc}
          className={clsx(baseImageClasses, className)}
          alt={alt || ''}
          loading="lazy"
          {...props}
        />
      );
    };

    const ReadmeLink = ({ href, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { node?: unknown }) => {
      const props = { ...rest };
      delete props.node;
      const LinkComponent = customMdxComponents.a;
      return <LinkComponent href={readmeHref(href, REPO_OWNER, repoDetails.name, branch)} {...props} />;
    };

    const ReadmeBlockquote = ({ children, ...rest }: React.HTMLAttributes<HTMLElement> & { node?: unknown; 'data-alert'?: string }) => {
      const props = { ...rest };
      delete props.node;
      const type = props['data-alert'] as AlertType | undefined;
      if (!type || !ALERT_TYPES.includes(type)) {
        const Quote = customMdxComponents.blockquote;
        return <Quote {...props}>{children}</Quote>;
      }
      const { Icon, color, ...titles } = ALERTS[type];
      return (
        <div role="note" className={clsx('not-prose my-6 rounded-md border-l-4 bg-zinc-900/70 px-4 py-3', color)}>
          <p className="flex items-center gap-2 font-semibold">
            <Icon className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
            {titles[language]}
          </p>
          <div className="[&>p]:mt-2 [&>p:first-child]:mt-2">{children}</div>
        </div>
      );
    };

    return {
      ...customMdxComponents,
      img: ImageComponent,
      a: ReadmeLink,
      blockquote: ReadmeBlockquote,
    };
  }, [branch, repoDetails.name, language]);

  // Get active translated content, with fallback
  const content = repoDetails[language] || repoDetails.en || repoDetails.es || { description: repoDetails.description, readme: '' };
  const description = content.description || repoDetails.description;
  const readmeContent = content.readme;

  return (
    <div lang={language} className="container mx-auto relative overflow-hidden">
      {/* --- Header --- */}
      <header className="relative py-16 sm:py-24 px-6 lg:px-8 text-center flex flex-col items-center">
        <div className="w-full flex justify-between items-center mb-8 max-w-4xl">
          {/* Contenedor para iconos y metadatos */}
          <div className="flex items-center gap-4 mt-5 text-sm">
            {repoDetails.html_url && (
              <a
                href={repoDetails.html_url}
                target="_blank"
                rel="noopener noreferrer"
                className="duration-200 hover:font-medium text-green-400 hover:text-green-300 flex items-center gap-1 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-green-400 focus-visible:ring-offset-zinc-900"
                title="View on GitHub"
              >
                <FaGithub className="w-5 h-5" aria-hidden="true" />
                <span>GitHub</span>
              </a>
            )}
            {/* Estrellas */}
            <span className="inline-flex items-center gap-1 text-zinc-400" title={`${repoDetails.stargazers_count} stars`}>
              <FaStar className={`w-4 h-4 ${repoDetails.stargazers_count > 0 ? 'text-yellow-500 animate-pulse' : ''}`} aria-hidden="true" />
              <span className="sr-only">{language === 'es' ? 'Estrellas: ' : 'Stars: '}</span>
              {repoDetails.stargazers_count}
            </span>
            {/* Views counter */}
            <ViewCounter
              slug={repoDetails.name}
              initialViews={initialViews}
              trackView={true}
              language={language}
            />
          </div>
          {/* Language Switcher */}
          <div className="mt-5">
            <LanguageToggle currentLang={language} onChange={handleLanguageChange} />
          </div>
        </div>

        {/* Título y Descripción */}
        <div className="mx-auto max-w-2xl lg:mx-0">
          <h1 className="text-green-400 text-4xl font-bold tracking-tight sm:text-5xl font-display break-words">
            {repoDetails.name}
          </h1>
          {description && (
            <p className="text-green-300 mt-4 text-lg leading-8">
              {description}
            </p>
          )}
        </div>
      </header>

      {/* --- Divisor --- */}
      <div className="w-full h-px bg-zinc-700 max-w-4xl mx-auto mb-12" />

      {/* --- Contenido del README --- */}
      <article className="px-4 pb-12 mx-auto max-w-4xl prose prose-invert prose-headings:text-green-400 prose-a:text-green-400 hover:prose-a:text-green-300 prose-strong:text-green-200">
        {readmeContent ? (
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            rehypePlugins={[
              rehypeRaw,
              rehypeGithubAlerts,
              // Headings keep their ids (#anchors work); no empty, nameless anchor links are added.
              rehypeSlug,
            ]}
            components={componentsForRender}
          >
            {readmeContent}
          </ReactMarkdown>
        ) : (
          <p className="text-center text-zinc-400 mt-10 italic">
            {language === 'es'
              ? 'No se pudo encontrar un archivo README.md o ocurrió un error al cargarlo.'
              : 'A README.md file could not be found or an error occurred while loading it.'}
          </p>
        )}
      </article>
    </div>
  );
}
