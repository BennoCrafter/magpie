import { Slider as K } from "@kobalte/core/slider";

export function Slider(props: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  format?: (value: number) => string;
}) {
  return (
    <K
      class="w-full py-1.5"
      value={[props.value]}
      onChange={([v]) => props.onChange(v)}
      minValue={props.min}
      maxValue={props.max}
      step={props.step ?? 1}
      getValueLabel={({ values }) => (props.format ? props.format(values[0]) : String(values[0]))}
    >
      <div class="mb-2 flex justify-between text-sm">
        <K.Label>{props.label}</K.Label>
        <K.ValueLabel class="text-muted tabular-nums" />
      </div>
      <K.Track class="relative h-1.5 rounded-full bg-line">
        <K.Fill class="absolute h-full rounded-full bg-primary" />
        <K.Thumb class="top-1/2 block size-4 -translate-y-1/2 rounded-full border-2 border-primary bg-panel shadow outline-none focus-visible:ring-4 focus-visible:ring-primary-soft">
          <K.Input />
        </K.Thumb>
      </K.Track>
    </K>
  );
}
