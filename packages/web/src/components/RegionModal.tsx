import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { CityEntry, MapCity } from '../screen/model';
import { CityDetails } from './CitiesTab';

export function RegionModal({ city, details, onClose }: { city: MapCity; details?: CityEntry | undefined; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | SVGElement | null;
    closeRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
      // Keep keyboard focus inside the modal, including when it has only one button.
      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'));
        const first = focusables[0], last = focusables[focusables.length - 1];
        if (!first || !last) return;
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (previouslyFocused && 'focus' in previouslyFocused) previouslyFocused.focus();
    };
  }, [onClose]);

  return createPortal(
    <div className="region-dialog-backdrop" onMouseDown={event => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="region-dialog" role="dialog" aria-modal="true" aria-labelledby="region-dialog-title" ref={dialogRef}>
        <div className="region-dialog-header">
          <div>
            <span className="region-dialog-kicker">Region information</span>
            <h2 id="region-dialog-title">{city.name}</h2>
          </div>
          <button className="region-dialog-close" ref={closeRef} type="button" aria-label="Close region information" onClick={onClose}>×</button>
        </div>
        {details ? <CityDetails city={details} /> : <p>No information about this city.</p>}
      </section>
    </div>,
    document.body,
  );
}
