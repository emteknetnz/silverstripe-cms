type ChoiceRadioProps = {
  id: string;
  name: string;
  label: string;
  description?: string;
  isChecked: boolean;
  onChoose: () => void;
};

/** One radio button of the add screen, with its description outside the name */
const ChoiceRadio = ({ id, name, label, description, isChecked, onChoose }: ChoiceRadioProps) => (
  <div>
    <label className="add-page__choice" htmlFor={id}>
      <input
        type="radio"
        id={id}
        name={name}
        checked={isChecked}
        aria-labelledby={`${id}-label`}
        aria-describedby={description ? `${id}-description` : undefined}
        onChange={onChoose}
      />
      <span id={`${id}-label`}>{label}</span>
    </label>
    {description ? (
      <p id={`${id}-description`} className="add-page__description">
        {description}
      </p>
    ) : null}
  </div>
);

export default ChoiceRadio;
