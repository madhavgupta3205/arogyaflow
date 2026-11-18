import * as React from 'react';
import QRCode from 'qrcode';

// QR as inline SVG (crisp in print, works offline). One path of 1×1 module squares.

export function QrCode({
  value,
  size = 112,
  label,
  className,
}: {
  value: string;
  size?: number;
  label: string;
  className?: string;
}) {
  const { d, n } = React.useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    let path = '';
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.modules.get(r, c)) path += `M${c + 4} ${r + 4}h1v1h-1z`;
      }
    }
    return { d: path, n: count + 8 }; // 4-module quiet zone
  }, [value]);
  return (
    <svg
      role="img"
      aria-label={label}
      data-qr={value}
      width={size}
      height={size}
      viewBox={`0 0 ${n} ${n}`}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect width={n} height={n} className="fill-slip-bg" />
      <path d={d} className="fill-slip-fg" />
    </svg>
  );
}
