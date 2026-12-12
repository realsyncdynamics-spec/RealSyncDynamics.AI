import { useState } from 'react';
import { PATH_CHOICES, recommendPath, type CustomerPath } from './pathChoice';

interface PathChoicePanelProps {
  onChoose: (id: CustomerPath) => void;
}

export function PathChoicePanel({ onChoose }: PathChoicePanelProps) {
  const [brief, setBrief] = useState('');
  const recommendation = brief.trim().length > 0 ? recommendPath(brief) : null;

  return (
    <div className="mt-8 space-y-4" data-testid="build-path-choice">
      <p className="text-sm text-titanium-400">
        Wählen Sie, was Sync & AI übernehmen soll. Die Beschreibung schlägt nur vor — sie startet nichts.
      </p>
      <label htmlFor="build-path-brief" className="block text-sm font-medium text-titanium-200">
        Was brauchen Sie? <span className="text-titanium-500">(optional)</span>
      </label>
      <textarea
        id="build-path-brief"
        value={brief}
        onChange={(event) => setBrief(event.target.value)}
        rows={3}
        placeholder="z. B. Wir haben ein Backend und brauchen eine neue Oberfläche."
        className="w-full resize-none border border-titanium-700 bg-obsidian-900 px-4 py-3 text-titanium-50 placeholder-titanium-500 focus:border-[#e4cfa2]/60 focus:outline-none"
      />
      {recommendation && (
        <p className="text-sm text-titanium-300" data-testid="build-path-recommendation">
          {recommendation.reason}
        </p>
      )}
      <div className="grid gap-3">
        {PATH_CHOICES.map((choice) => {
          const suggested = recommendation?.path === choice.id;
          return (
            <button
              key={choice.id}
              type="button"
              onClick={() => onChoose(choice.id)}
              aria-pressed={suggested}
              className={`border px-4 py-4 text-left transition-colors ${
                suggested
                  ? 'border-[#e4cfa2]/60 bg-[#e4cfa2]/5'
                  : 'border-titanium-800 hover:border-[#e4cfa2]/40'
              }`}
            >
              <span className="block text-sm font-medium text-titanium-50">{choice.title}</span>
              <span className="mt-1 block text-sm text-titanium-400">{choice.audience}</span>
              <span className="mt-2 block text-xs text-titanium-500">{choice.limit}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
