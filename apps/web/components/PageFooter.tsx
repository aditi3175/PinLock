import type { ReactNode } from 'react';

/** Inner pages' footer: one quiet strip with the page's own note (read-only / testnet), else the project line.
 *  The "Watch it refuse" end section is on the home page only. id="end" lets InnerScript switch the nav back to dark. */
export function PageFooter({ note }: { note?: ReactNode }) {
  return (
    <div className="pagefoot" id="end">
      <div className="wrap">{note ?? <span>PINLOCK · STELLAR HACKS: FULL ORBIT</span>}</div>
    </div>
  );
}
