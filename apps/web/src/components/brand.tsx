import Link from "next/link";

export function BrandMark() {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      viewBox="0 0 32 32"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M16 3.5 28 10v12L16 28.5 4 22V10l12-6.5Z"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <path
        d="M16 9v14M11 14h10"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="2"
      />
    </svg>
  );
}

export function Brand() {
  return (
    <Link aria-label="Church ERP home" className="brand" href="/">
      <span aria-hidden="true" className="brand-mark">
        <BrandMark />
      </span>
      <span className="brand-name">
        Church<span>ERP</span>
      </span>
    </Link>
  );
}
