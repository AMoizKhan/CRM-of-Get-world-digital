"use client";

import Image from "next/image";
import { Globe, Mail, MapPin, Phone } from "lucide-react";

export interface PreviewBranding {
  companyName: string;
  email: string;
  phone: string;
  website: string;
  address: string;
}

export function BrandedEmailPreviewCard({
  fromLabel,
  toName,
  toEmail,
  subject,
  body,
  branding,
  badgeLabel,
}: {
  fromLabel: string;
  toName: string;
  toEmail: string;
  subject: string;
  body: string;
  branding: PreviewBranding;
  badgeLabel?: string;
}) {
  const paragraphs = body
    .trim()
    .split(/\n{2,}/)
    .filter((block) => block.trim().length > 0);

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
      {/* Inbox Header Chrome */}
      <div className="border-b border-slate-100 bg-slate-50/80 px-4 py-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-300" />
            <span className="h-2.5 w-2.5 rounded-full bg-amber-300" />
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-300" />
            <span className="ml-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Live Email Preview
            </span>
          </div>
          {badgeLabel ? (
            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200/70">
              {badgeLabel}
            </span>
          ) : null}
        </div>
        <div className="mt-2.5 space-y-1 text-slate-600">
          <div className="flex gap-2">
            <span className="w-14 shrink-0 font-medium text-slate-400">From</span>
            <span className="truncate font-medium text-slate-800">{fromLabel}</span>
          </div>
          <div className="flex gap-2">
            <span className="w-14 shrink-0 font-medium text-slate-400">To</span>
            <span className="truncate text-slate-700">
              {toName} &lt;{toEmail || "no-email"}&gt;
            </span>
          </div>
          <div className="flex gap-2">
            <span className="w-14 shrink-0 font-medium text-slate-400">Subject</span>
            <span className="font-semibold text-slate-900">{subject || "(No subject)"}</span>
          </div>
        </div>
      </div>

      {/* Rendered Branded Email Canvas */}
      <div className="bg-[#f4f6fb] p-4 sm:p-5">
        <div className="mx-auto max-w-[560px] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          {/* Dark Navy Brand Banner */}
          <div className="flex items-center gap-3 bg-gradient-to-r from-[#141c34] to-[#0f172a] px-5 py-4 text-white">
            <Image
              src="/logo.png"
              alt={branding.companyName}
              width={40}
              height={34}
              className="h-8 w-auto shrink-0 object-contain"
              unoptimized
            />
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-tight text-white">
                {branding.companyName}
              </div>
              <div className="truncate text-[11px] text-slate-300">
                Digital Growth, Web &amp; Technology Solutions
              </div>
            </div>
          </div>

          {/* Gradient Accent Bar */}
          <div className="h-1 bg-gradient-to-r from-indigo-600 via-blue-600 to-emerald-500" />

          {/* Email Message Body */}
          <div className="space-y-3 px-5 py-5 text-[13.5px] leading-relaxed text-slate-700">
            {paragraphs.length > 0 ? (
              paragraphs.map((block, idx) => (
                <p key={idx} className="whitespace-pre-line">
                  {block}
                </p>
              ))
            ) : (
              <p className="italic text-slate-400">Write your email message to see the live preview here.</p>
            )}
          </div>

          {/* Branded Signature Card */}
          <div className="px-5 pb-5">
            <div className="flex items-start gap-3 rounded-xl border border-slate-200 border-l-4 border-l-indigo-600 bg-slate-50/90 p-3.5">
              <Image
                src="/logo.png"
                alt={branding.companyName}
                width={32}
                height={28}
                className="mt-0.5 h-7 w-auto shrink-0 object-contain"
                unoptimized
              />
              <div className="min-w-0 space-y-1 text-[11.5px] text-slate-600">
                <div className="text-xs font-bold text-slate-900">{branding.companyName}</div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <span className="inline-flex items-center gap-1 text-indigo-700">
                    <Mail className="h-3 w-3" />
                    {branding.email}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Phone className="h-3 w-3 text-slate-400" />
                    {branding.phone}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <span className="inline-flex items-center gap-1 text-indigo-700">
                    <Globe className="h-3 w-3" />
                    {branding.website.replace(/^https?:\/\//i, "")}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3 text-slate-400" />
                    {branding.address}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Unsubscribe Footer */}
        <p className="mt-3 text-center text-[11px] text-slate-400">
          Prefer not to receive outreach emails from {branding.companyName}?{" "}
          <span className="text-indigo-600 underline">Unsubscribe here</span>.
        </p>
      </div>
    </div>
  );
}
