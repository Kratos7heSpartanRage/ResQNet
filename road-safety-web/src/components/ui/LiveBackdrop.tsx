export function LiveBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      style={{ opacity: 'var(--live-bg-opacity)' }}
    >
      {/* Subtle drifting ambient color fields */}
      <div
        className="live-orb-a absolute -top-28 -left-24 h-96 w-96 rounded-full blur-3xl"
        style={{ background: 'radial-gradient(circle, rgba(217, 148, 56, 0.14), transparent 70%)' }}
      />
      <div
        className="live-orb-b absolute top-1/3 -right-28 h-[28rem] w-[28rem] rounded-full blur-3xl"
        style={{ background: 'radial-gradient(circle, rgba(46, 125, 50, 0.10), transparent 70%)' }}
      />
      <div
        className="live-orb-a absolute -bottom-28 left-1/3 h-80 w-80 rounded-full blur-3xl"
        style={{ background: 'radial-gradient(circle, rgba(2, 119, 189, 0.09), transparent 70%)' }}
      />

      {/* Rich live highway, ring-road, and H3 corridor network */}
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full"
        fill="none"
      >
        {/* Static faint arterial base map */}
        <path d="M-60 130 Q 340 80, 720 190 T 1500 120" stroke="var(--color-primary)" strokeOpacity="0.09" strokeWidth="1.25" />
        <path d="M-40 420 Q 360 350, 760 440 T 1500 370" stroke="var(--color-info)" strokeOpacity="0.09" strokeWidth="1.25" />
        <path d="M-60 760 Q 420 680, 820 790 T 1500 710" stroke="var(--color-primary)" strokeOpacity="0.08" strokeWidth="1.25" />
        <path d="M160 -40 Q 250 320, 190 940" stroke="var(--color-info)" strokeOpacity="0.08" strokeWidth="1.25" />
        <path d="M1180 -40 Q 1080 420, 1260 940" stroke="var(--color-success)" strokeOpacity="0.08" strokeWidth="1.25" />

        {/* Animated live emergency corridors */}
        <path
          d="M-40 220 C 280 140, 520 340, 860 250 S 1240 120, 1480 210"
          stroke="var(--color-info)"
          strokeOpacity="0.22"
          strokeWidth="2"
          className="live-corridor-line"
        />
        <path
          d="M-20 640 C 310 560, 560 720, 920 590 S 1260 480, 1490 610"
          stroke="var(--color-primary)"
          strokeOpacity="0.2"
          strokeWidth="2"
          className="live-corridor-line-slow"
        />
        <path
          d="M-40 80 C 340 200, 640 40, 1020 140 S 1300 290, 1480 130"
          stroke="var(--color-warning)"
          strokeOpacity="0.18"
          strokeWidth="1.75"
          className="live-corridor-line-slow"
        />
        <path
          d="M-40 490 C 240 420, 480 540, 740 460 S 1140 340, 1480 460"
          stroke="var(--color-success)"
          strokeOpacity="0.19"
          strokeWidth="1.75"
          className="live-corridor-line"
        />
        <path
          d="M-20 820 C 290 740, 610 860, 980 740 S 1290 690, 1480 810"
          stroke="var(--color-info)"
          strokeOpacity="0.18"
          strokeWidth="1.75"
          className="live-corridor-line"
        />

        {/* North-South & diagonal expressways */}
        <path
          d="M220 -20 C 320 260, 480 420, 410 920"
          stroke="var(--color-success)"
          strokeOpacity="0.18"
          strokeWidth="1.75"
          className="live-corridor-line"
        />
        <path
          d="M680 -20 C 610 240, 790 480, 710 920"
          stroke="var(--color-primary)"
          strokeOpacity="0.17"
          strokeWidth="1.75"
          className="live-corridor-line-slow"
        />
        <path
          d="M1040 -20 C 1110 260, 940 520, 1080 920"
          stroke="var(--color-info)"
          strokeOpacity="0.18"
          strokeWidth="1.75"
          className="live-corridor-line"
        />
        <path
          d="M1330 -20 C 1270 300, 1380 560, 1290 920"
          stroke="var(--color-warning)"
          strokeOpacity="0.16"
          strokeWidth="1.5"
          className="live-corridor-line-slow"
        />
        <path
          d="M-30 780 L 1460 110"
          stroke="var(--color-sos)"
          strokeOpacity="0.1"
          strokeWidth="1.5"
          className="live-corridor-line"
        />
        <path
          d="M120 -20 L 1360 910"
          stroke="var(--color-primary)"
          strokeOpacity="0.11"
          strokeWidth="1.5"
          className="live-corridor-line-slow"
        />

        {/* Outer ring-road arc */}
        <ellipse
          cx="720"
          cy="450"
          rx="480"
          ry="290"
          stroke="var(--color-primary)"
          strokeOpacity="0.12"
          strokeWidth="1.5"
          className="live-corridor-line"
        />
        <ellipse
          cx="720"
          cy="450"
          rx="260"
          ry="160"
          stroke="var(--color-info)"
          strokeOpacity="0.13"
          strokeWidth="1.5"
          className="live-corridor-line-slow"
        />

        {/* Faint H3 hexagon clusters */}
        <polygon
          points="340,192 368,208 368,240 340,256 312,240 312,208"
          stroke="var(--color-info)"
          strokeOpacity="0.16"
          strokeWidth="1.25"
        />
        <polygon
          points="915,560 943,576 943,608 915,624 887,608 887,576"
          stroke="var(--color-success)"
          strokeOpacity="0.16"
          strokeWidth="1.25"
        />
        <polygon
          points="1160,153 1188,169 1188,201 1160,217 1132,201 1132,169"
          stroke="var(--color-sos)"
          strokeOpacity="0.14"
          strokeWidth="1.25"
        />

        {/* Pulsing corridor hubs */}
        <g transform="translate(340, 224)">
          <circle r="14" stroke="var(--color-info)" strokeOpacity="0.38" strokeWidth="1.5" className="live-beacon-ring" />
          <circle r="3.5" fill="var(--color-info)" fillOpacity="0.55" />
        </g>
        <g transform="translate(915, 592)">
          <circle r="14" stroke="var(--color-success)" strokeOpacity="0.38" strokeWidth="1.5" className="live-beacon-ring" style={{ animationDelay: '0.9s' }} />
          <circle r="3.5" fill="var(--color-success)" fillOpacity="0.55" />
        </g>
        <g transform="translate(1160, 185)">
          <circle r="14" stroke="var(--color-sos)" strokeOpacity="0.32" strokeWidth="1.5" className="live-beacon-ring" style={{ animationDelay: '1.8s' }} />
          <circle r="3.5" fill="var(--color-sos)" fillOpacity="0.45" />
        </g>
        <g transform="translate(650, 310)">
          <circle r="12" stroke="var(--color-primary)" strokeOpacity="0.35" strokeWidth="1.5" className="live-beacon-ring" style={{ animationDelay: '2.4s' }} />
          <circle r="3" fill="var(--color-primary)" fillOpacity="0.5" />
        </g>
        <g transform="translate(260, 620)">
          <circle r="12" stroke="var(--color-warning)" strokeOpacity="0.35" strokeWidth="1.5" className="live-beacon-ring" style={{ animationDelay: '1.4s' }} />
          <circle r="3" fill="var(--color-warning)" fillOpacity="0.5" />
        </g>
      </svg>
    </div>
  );
}
