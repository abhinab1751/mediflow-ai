import React from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { PageTitle, PublicLayout } from '../components/PublicLayout.jsx';
import { RollButton } from '../components/RollButton.jsx';
import { PACKAGES } from '../lib/checkups.js';
import { priceText, usePrices } from '../lib/usePrices.js';

export function CheckupsPage() {
  const prices = usePrices();
  return (
    <PublicLayout title="Health check-ups">
      <PageTitle about="Pick a package and a morning. You pay after you book. Feeling ill now? See a doctor instead of booking a check-up.">
        Health check-ups
      </PageTitle>
      <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2">
        {PACKAGES.map((pack) => (
          <article key={pack.key} className="flex flex-col gap-4 rounded-2xl border border-line bg-elevated p-6">
            <div>
              <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-ink">{pack.name}</h2>
              <p className="text-[14px] text-ink-secondary">{pack.about}</p>
            </div>
            <p className="font-serif text-[36px] leading-none tracking-[-0.025em] text-ink">
              {priceText(prices, pack.key)}
            </p>
            <ul className="flex flex-col gap-2 text-[14px] text-ink-secondary">
              {pack.tests.map((name) => (
                <li key={name} className="flex items-start gap-2.5">
                  <Check className="mt-1 h-3.5 w-3.5 shrink-0 text-ink" />
                  {name}
                </li>
              ))}
            </ul>
            <RollButton
              as={Link}
              to={`/checkups/${pack.key}`}
              aria-label={`Book the ${pack.name}`}
              className="mt-auto inline-flex h-11 items-center justify-center rounded-full bg-action text-[14px] font-medium text-action-ink transition hover:bg-action-hover"
            >
              Book this check-up
            </RollButton>
          </article>
        ))}
      </div>
      <p className="mt-5 text-[13px] text-ink-muted">Example tests and prices, for this test version.</p>
    </PublicLayout>
  );
}
