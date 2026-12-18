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
        style={{ background: 'radial-gradient(circle, rgba(2, 119, 189, 0.16), transparent 70%)' }}
      />
      <div
        className="live-orb-b absolute top-1/3 -right-28 h-[28rem] w-[28rem] rounded-full blur-3xl"
        style={{ background: 'radial-gradient(circle, rgba(46, 125, 50, 0.12), transparent 70%)' }}
      />
      <div
        className="live-orb-a absolute -bottom-28 left-1/3 h-80 w-80 rounded-full blur-3xl"
        style={{ background: 'radial-gradient(circle, rgba(237, 108, 2, 0.1), transparent 70%)' }}
      />

      {/* Animated live corridor vectors & H3 radar beacons */}
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full"
        fill="none"
      >
        <path
          d="M-40 220 C 280 140, 520 340, 860 250 S 1240 120, 1480 210"
          stroke="var(--color-info)"
          strokeOpacity="0.16"
          strokeWidth="2"
          className="live-corridor-line"
        />
        <path
          d="M-20 640 C 310 560, 560 720, 920 590 S 1260 480, 1490 610"
          stroke="var(--color-primary)"
          strokeOpacity="0.14"
          strokeWidth="2"
          className="live-corridor-line-slow"
        />
        <path
          d="M220 -20 C 320 260, 480 420, 410 920"
          stroke="var(--color-success)"
          strokeOpacity="0.12"
          strokeWidth="1.75"
          className="live-corridor-line"
        />

        {/* Faint pulsing corridor hubs */}
        <g transform="translate(340, 224)">
          <circle r="14" stroke="var(--color-info)" strokeOpacity="0.35" strokeWidth="1.5" className="live-beacon-ring" />
          <circle r="3.5" fill="var(--color-info)" fillOpacity="0.45" />
        </g>
        <g transform="translate(915, 592)">
          <circle r="14" stroke="var(--color-success)" strokeOpacity="0.35" strokeWidth="1.5" className="live-beacon-ring" style={{ animationDelay: '1.1s' }} />
          <circle r="3.5" fill="var(--color-success)" fillOpacity="0.45" />
        </g>
        <g transform="translate(1160, 185)">
          <circle r="14" stroke="var(--color-sos)" strokeOpacity="0.3" strokeWidth="1.5" className="live-beacon-ring" style={{ animationDelay: '2.2s' }} />
          <circle r="3.5" fill="var(--color-sos)" fillOpacity="0.4" />
        </g>
      </svg>
    </div>
  );
}
