"use client";

import React from 'react';

export default function PresentacionPublicaPage() {
  return (
    <div className="fixed inset-0 z-50 bg-[#181417] overflow-hidden">
      <iframe
        src="/presentacion.html"
        title="Milesi, Cicconi, Brigi & Asoc. - Presentación Institucional"
        className="w-screen h-screen border-0 block"
      />
    </div>
  );
}
