import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { _t } from '@silverstripe/admin';
import './MoreOptions.css';

type MoreOptionsProps = {
  /** The content of the panel. `dismiss` closes it, with the focus back on the button */
  children: (dismiss: () => void) => ReactNode;
};

/** The "More options" button and the panel that it opens above itself */
const MoreOptions = ({ children }: MoreOptionsProps) => {
  const [isOpen, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const buttonId = useId();

  // The focus moves first, so a dialog that an action opens gives it back to a button that exists
  const dismiss = () => {
    // By ID, because lint refuses a ref in a function that the render hands out
    document.getElementById(buttonId)?.focus();
    setOpen(false);
  };

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        buttonRef.current?.focus();
        setOpen(false);
      }
    };
    const handleMouseDown = (event: MouseEvent) => {
      if (event.target instanceof Node && !wrapperRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [isOpen]);

  return (
    <div className="more-options" ref={wrapperRef}>
      <button
        ref={buttonRef}
        id={buttonId}
        type="button"
        className="btn btn-secondary"
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        onClick={() => setOpen(!isOpen)}
      >
        {_t('SilverStripe\\CMS\\Model\\SiteTree.MoreOptions', 'More options')}
      </button>
      {isOpen && (
        <div className="more-options__panel" id={panelId}>
          {children(dismiss)}
        </div>
      )}
    </div>
  );
};

export default MoreOptions;
