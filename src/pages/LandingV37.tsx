import { useEffect, useRef } from 'react';
import { openAssistant } from '../features/assistant/openAssistant';
import { mountV37 } from './landing-v37/mount.mjs';
import markup from './landing-v37/markup.html?raw';
import './landing-v37/landing.css';

/** Owner-selected public storefront. V37 is a reviewed first-party static fragment;
 * no external script injection, backend duplication, or second customer chatbot.
 * The existing global governed SYNC assistant, auth and CookieConsent stay mounted. */
export function LandingV37() {
  const surface = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = surface.current;
    if (!node) return;
    // Build-time, trusted repository content only. No user-provided HTML or remote fetch.
    node.innerHTML = markup;
    const dispose = mountV37(node);
    const button = node.querySelector('[data-v37-open-sync]');
    const startSync = () => { if (!openAssistant()) window.location.assign('/ki-bots'); };
    button?.addEventListener('click', startSync);
    return () => { button?.removeEventListener('click', startSync); dispose(); node.replaceChildren(); };
  }, []);
  return <div className="rs-v37" ref={surface} data-testid="landing-v37" />;
}
