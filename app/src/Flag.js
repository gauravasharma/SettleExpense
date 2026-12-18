import React from 'react';
import { CURRENCIES } from './currency';

// Small inline flags (emoji flags don't render on Windows). Keyed by currency code,
// since a user's currency is our stand-in for their country.
const STRIPE = 20 / 13;

const SHAPES = {
  USD: (
    <>
      <rect width="30" height="20" fill="#fff" />
      {Array.from({ length: 7 }, (_, i) => (
        <rect key={i} y={i * 2 * STRIPE} width="30" height={STRIPE} fill="#B22234" />
      ))}
      <rect width="12" height={7 * STRIPE} fill="#3C3B6E" />
      {Array.from({ length: 12 }, (_, i) => (
        <circle key={i} cx={1.6 + (i % 4) * 2.9} cy={1.6 + Math.floor(i / 4) * 3.4} r=".55" fill="#fff" />
      ))}
    </>
  ),
  INR: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <rect width="30" height="6.67" fill="#FF9933" />
      <rect y="13.33" width="30" height="6.67" fill="#138808" />
      <circle cx="15" cy="10" r="2.6" fill="none" stroke="#000080" strokeWidth=".8" />
      <circle cx="15" cy="10" r=".7" fill="#000080" />
    </>
  )
};

const Flag = ({ code, className = '' }) => {
  if (!SHAPES[code]) return null;
  const country = CURRENCIES[code].country;
  return (
    <svg className={`flag ${className}`} viewBox="0 0 30 20" role="img" aria-label={country}>
      <title>{country}</title>
      {SHAPES[code]}
    </svg>
  );
};

export default Flag;
