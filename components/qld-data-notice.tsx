import { useId, useRef } from "react";
import { BadgeInfo, ChevronRight, X } from "lucide-react";

// Keep the approved notices accessible even when the live feed is unavailable.
// When the feed is ready its current licence notice takes precedence.
const fallbackNotice = "© State of Queensland (Department of Energy and Climate) [2027]. In consideration of the State permitting use of this data you acknowledge and agree that the State gives no warranty in relation to the data (including accuracy, reliability, completeness, currency or suitability) and accepts no liability (including without limitation, liability in negligence) for any loss, damage or costs (including consequential damage) relating to any use of the data. Data must not be used for direct marketing or be used in breach of the privacy laws.\n\nBased on or contains data provided by the State of Queensland (Department of Energy and Climate) [2027]. In consideration of the State permitting use of this data you acknowledge and agree that the State gives no warranty in relation to the data (including accuracy, reliability, completeness, currency or suitability) and accepts no liability (including without limitation, liability in negligence) for any loss, damage or costs (including consequential damage) relating to any use of the data. Data must not be used for direct marketing or be used in breach of the privacy laws.";

export function QldDataNotice({ notice }: { notice?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const dialogId = useId(), titleId = useId();
  return (
    <>
      <button className="ft-linkrow ft-licence-trigger" type="button" aria-haspopup="dialog" aria-controls={dialogId}
        onClick={() => dialog.current?.showModal()}>
        <BadgeInfo size={19} aria-hidden="true" />
        Queensland fuel price data
        <ChevronRight size={16} aria-hidden="true" />
      </button>
      <dialog className="ft-licence-dialog" ref={dialog} id={dialogId} aria-labelledby={titleId}>
        <div className="ft-licence-header">
          <h2 id={titleId}>Queensland fuel price data</h2>
          <button type="button" aria-label="Close Queensland fuel price data" onClick={() => dialog.current?.close()}>
            <X size={21} aria-hidden="true" />
          </button>
        </div>
        <div className="ft-licence-body">
          <p>Queensland fuel price reporting scheme. Distances and estimates are calculated by FuelTiming. Further publication and direct marketing are prohibited. Check the pump price before filling.</p>
          {(notice?.trim() || fallbackNotice).split(/\n\s*\n/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}
        </div>
      </dialog>
    </>
  );
}
