import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#1B6B4A",
          borderRadius: 36,
        }}
      >
        <svg width="128" height="128" viewBox="0 0 64 64">
          <rect
            x="6"
            y="6"
            width="52"
            height="52"
            rx="12"
            fill="none"
            stroke="#F1EEEA"
            strokeWidth="5.5"
          />
          <rect x="17" y="19" width="30" height="6" rx="2" fill="#F1EEEA" />
          <rect
            x="17"
            y="29"
            width="23"
            height="6"
            rx="2"
            fill="#F1EEEA"
            opacity="0.7"
          />
          <rect x="17" y="39" width="16" height="6" rx="2" fill="#F1EEEA" />
          <circle cx="44" cy="42" r="3.8" fill="#F4C86A" />
        </svg>
      </div>
    ),
    { ...size },
  );
}
