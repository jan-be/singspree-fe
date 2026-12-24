import React from "react";

/** What the pages of text (this folder) are set in. */
export const link = "text-[#ff8ae6] hover:text-white underline underline-offset-4 decoration-white/25 hover:decoration-white/60 transition-colors";
export const list = "list-disc pl-5 space-y-2 marker:text-white/30";

/** A part of such a page under its heading */
export const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="space-y-3">
    <h2 className="text-lg sm:text-xl font-semibold tracking-[-0.015em] text-white">{title}</h2>
    {children}
  </section>
);
