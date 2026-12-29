import { _t } from '@silverstripe/admin';
import type { PreviewMode } from '../../lib/usePreviewMode';
import './PreviewModeSelector.css';

type PreviewModeSelectorProps = {
  mode: PreviewMode;
  onChange: (mode: PreviewMode) => void;
};

/** The three buttons that choose between the form, the preview and both */
const PreviewModeSelector = ({ mode, onChange }: PreviewModeSelectorProps) => {
  const modes: { name: PreviewMode; label: string }[] = [
    { name: 'edit', label: _t('Admin.EDIT', 'Edit') },
    { name: 'split', label: _t('CMS.SPLIT', 'Split') },
    { name: 'preview', label: _t('CMS.PREVIEW', 'Preview') },
  ];

  return (
    <div
      role="group"
      aria-label={_t('Admin.PREVIEW_MODE', 'Preview mode')}
      className="btn-group preview-mode-selector"
    >
      {modes.map(({ name, label }) => (
        <button
          key={name}
          type="button"
          className={`btn btn-secondary${name === mode ? ' active' : ''}`}
          aria-pressed={name === mode}
          onClick={() => onChange(name)}
        >
          {label}
        </button>
      ))}
    </div>
  );
};

export default PreviewModeSelector;
