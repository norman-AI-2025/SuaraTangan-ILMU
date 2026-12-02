export function PositioningGuide({ ready }: { ready: boolean }) {
  return <svg className="positioning-guide" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true" fill="none" stroke={ready ? '#30d368' : '#fff'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path vectorEffect="non-scaling-stroke" d="M120 150V95Q120 70 145 70H190 M810 70H855Q880 70 880 95V150 M120 850V905Q120 930 145 930H190 M810 930H855Q880 930 880 905V850"/>
    <g opacity=".55">
      <ellipse vectorEffect="non-scaling-stroke" cx="500" cy="230" rx="90" ry="145"/>
      <path vectorEffect="non-scaling-stroke" d="M445 390C430 460 270 370 260 590C230 690 250 790 250 860 M555 390C570 460 730 370 740 590C770 690 750 790 750 860"/>
    </g>
  </svg>;
}
