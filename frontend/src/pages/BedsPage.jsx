import React from 'react';
import { BedTour } from '../components/BedTour.jsx';
import { PageTitle, PublicLayout } from '../components/PublicLayout.jsx';
import { useAuth } from '../context/AuthContext.jsx';

export function BedsPage() {
  const { session } = useAuth();
  return (
    <PublicLayout title="Beds">
      <PageTitle about="Look around the wards as if you were there, and see which beds are free right now. You never see who is in a bed.">
        Walk through the hospital
      </PageTitle>
      <div className="mt-8">
        {/* The key loads the beds again when demo mode starts on this page. */}
        <BedTour key={session?.mode || 'visitor'} />
      </div>
    </PublicLayout>
  );
}
