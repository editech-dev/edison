"use client";

import React from 'react';

interface LanguageToggleProps {
  currentLang: 'es' | 'en';
  onChange: (lang: 'es' | 'en') => void;
}

const OPTIONS = [
  { code: 'es', label: 'ES', name: 'Español' },
  { code: 'en', label: 'EN', name: 'English' },
] as const;

export default function LanguageToggle({ currentLang, onChange }: LanguageToggleProps) {
  return (
    <div
      role="group"
      aria-label="Language / Idioma"
      className="inline-flex rounded-lg border border-zinc-700 bg-zinc-900/60 p-1 backdrop-blur-md shadow-[0_0_15px_rgba(0,0,0,0.5)]"
    >
      {OPTIONS.map(({ code, label, name }) => (
        <button
          key={code}
          type="button"
          lang={code}
          aria-pressed={currentLang === code}
          onClick={() => onChange(code)}
          className={`px-4 py-1.5 text-xs sm:text-sm font-bold rounded-md transition-all duration-300 ease-in-out cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-green-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a0a0a] ${
            currentLang === code
              ? 'bg-green-500 text-black shadow-[0_0_10px_rgba(34,197,94,0.3)] scale-105'
              : 'text-zinc-400 hover:text-white hover:bg-zinc-800/40'
          }`}
        >
          {label}
          <span className="sr-only"> — {name}</span>
        </button>
      ))}
    </div>
  );
}
