import type { ReactNode } from "react";

export function Table({ headers, children }: { headers: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="bg-primary text-on-primary">
            {headers.map((h) => (
              <th key={h} scope="col" className="px-2 pt-2.5 pb-1.5 font-heading text-lg leading-none font-normal tracking-wide">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function Cell({ children, className = "" }: { children?: ReactNode; className?: string }) {
  return <td className={`border-b-2 border-primary/15 px-2 py-2 align-top ${className}`}>{children}</td>;
}
