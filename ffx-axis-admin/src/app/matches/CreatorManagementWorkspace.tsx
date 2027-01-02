'use client';

import { useEffect, useState } from 'react';
import { CreatorMatchesManagementPanel } from '../creator-matches/CreatorMatchesManagementPanel';
import { CreatorMatchFormBuilderPanel } from '../creator-matches/form/CreatorMatchFormBuilderPanel';

type CreatorSetupStep = 'access' | 'form';

const STEPS: { id: CreatorSetupStep; title: string; description: string }[] = [
  { id: 'access', title: '1. Access & limits', description: 'Turn creator matches on, set approval and quotas, and control creator access.' },
  { id: 'form', title: '2. Build the form', description: 'Choose creator-facing fields, options, media settings, and conditional rules.' },
];

export function CreatorManagementWorkspace() {
  const [step, setStep] = useState<CreatorSetupStep>('access');
  const [formVisited, setFormVisited] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('section') === 'creator-form') {
      setStep('form');
      setFormVisited(true);
    }
  }, []);

  const selectStep = (next: CreatorSetupStep) => {
    setStep(next);
    if (next === 'form') setFormVisited(true);
    const url = new URL(window.location.href);
    url.searchParams.set('section', next === 'form' ? 'creator-form' : 'creator-matches');
    window.history.replaceState(null, '', url);
  };

  return (
    <div className="mt-4 space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        {STEPS.map((item) => (
          <button
            key={item.id}
            className={`rounded-xl border p-4 text-left transition ${step === item.id ? 'border-primary bg-primary/10' : 'border-border bg-raised hover:border-primary'}`}
            onClick={() => selectStep(item.id)}
            aria-current={step === item.id ? 'step' : undefined}
          >
            <span className={`block text-sm font-bold ${step === item.id ? 'text-primaryBright' : 'text-slate-200'}`}>{item.title}</span>
            <span className="mt-1 block text-xs text-slate-400">{item.description}</span>
          </button>
        ))}
      </div>
      <div className="rounded-lg border border-border bg-raised px-4 py-3 text-sm text-slate-300">
        Individual creator matches are managed in <strong>Matches → All Matches</strong>. Filter by <strong>Creator-hosted</strong> to edit a match, manage registrations, room credentials, and results.
      </div>
      <div hidden={step !== 'access'} aria-hidden={step !== 'access'}>
        <CreatorMatchesManagementPanel />
      </div>
      {formVisited ? (
        <div hidden={step !== 'form'} aria-hidden={step !== 'form'}>
          <CreatorMatchFormBuilderPanel />
        </div>
      ) : null}
    </div>
  );
}
