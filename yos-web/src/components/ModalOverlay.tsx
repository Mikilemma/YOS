'use client';

import { useEffect, useRef, type HTMLAttributes } from 'react';

export default function ModalOverlay({ children, className, ...props }: HTMLAttributes<HTMLDialogElement>) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const origin = document.activeElement;
    const heading = dialog.querySelector('h2,h3,h4');
    if (heading) dialog.setAttribute('aria-label', heading.textContent || 'Dialog');
    dialog.showModal();
    return () => {
      dialog.close();
      if (origin instanceof HTMLElement && origin.isConnected) origin.focus();
    };
  }, []);
  return <dialog {...props} ref={ref} className={className + ' yos-dialog'} onCancel={event => {
    event.preventDefault();
    const dismiss = Array.from(event.currentTarget.querySelectorAll('button')).find(button =>
      /^(cancel|go back|close)/i.test(button.textContent?.trim() || button.getAttribute('aria-label') || '') ||
      button.querySelector('svg.lucide-x')
    );
    if (dismiss && !dismiss.disabled) dismiss.click();
  }}>{children}</dialog>;
}
