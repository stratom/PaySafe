import type { ReactNode } from 'react';

/** Cabecera mínima de página: título solo para lectores de pantalla y una fila con indicadores y acciones. */
export function PageTop({ title, metrics, actions }: { title: string; metrics?: ReactNode; actions?: ReactNode }) {
  return <>
    <h1 className="sr-only">{title}</h1>
    {(metrics || actions) && <div className={`page-top ${metrics ? '' : 'page-top-actions-only'}`}>{metrics}{actions && <div className="page-top-actions">{actions}</div>}</div>}
  </>;
}
