"use client";

import { motion, AnimatePresence } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";

import { useLocale } from "@/lib/i18n/context";

/**
 * The mobile call to action.
 *
 * Most of these reports are opened from a LinkedIn message on a phone, so the
 * pricing section can be a long scroll away. The bar appears only after the
 * reader has genuinely engaged — past the first screen — and disappears once
 * the pricing section it points at is on screen, so it never covers the thing
 * it is advertising.
 */
export function StickyCta({ targetId }: { targetId: string }) {
  const { t } = useLocale();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const target = document.getElementById(targetId);

    const onScroll = () => {
      const scrolledEnough = window.scrollY > window.innerHeight * 0.9;
      if (!target) {
        setVisible(scrolledEnough);
        return;
      }
      const rect = target.getBoundingClientRect();
      const pricingOnScreen = rect.top < window.innerHeight && rect.bottom > 0;
      setVisible(scrolledEnough && !pricingOnScreen);
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [targetId]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ y: 80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 80, opacity: 0 }}
          transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-ink-200 bg-white/95 p-3 backdrop-blur lg:hidden"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
        >
          <a href={`#${targetId}`} className="btn-primary group w-full">
            {t.narrative.stickyCta}
            <ArrowRight
              className="h-4 w-4 transition-transform group-hover:translate-x-0.5 rtl:rotate-180"
              aria-hidden="true"
            />
          </a>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
