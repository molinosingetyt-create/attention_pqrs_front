import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { Observable, map } from 'rxjs';

export interface AvisoDialogData {
  titulo: string;
  mensaje: string;
  /** Líneas de detalle (se muestran como lista). */
  detalle?: string[];
  /** Nota final, en texto pequeño. */
  nota?: string;
  tipo?: 'info' | 'warning' | 'error';
  aceptarTexto?: string;
  /** Si se omite, el diálogo solo tiene el botón de aceptar. */
  cancelarTexto?: string;
}

/** Modal para confirmaciones y errores con detalle (reemplaza confirm()/alert() nativos). */
@Component({
  selector: 'app-aviso-dialog',
  standalone: true,
  imports: [CommonModule, MatDialogModule, MatIconModule],
  template: `
    <div class="aviso" [class]="'aviso aviso--' + (data.tipo || 'info')">
      <div class="aviso__head">
        <mat-icon>{{ icono }}</mat-icon>
        <h2>{{ data.titulo }}</h2>
      </div>
      <p class="aviso__msg">{{ data.mensaje }}</p>
      @if (data.detalle?.length) {
        <ul class="aviso__detalle">
          @for (d of data.detalle; track $index) {
            <li>{{ d }}</li>
          }
        </ul>
      }
      @if (data.nota) {
        <p class="aviso__nota">{{ data.nota }}</p>
      }
      <div class="aviso__acciones">
        @if (data.cancelarTexto) {
          <button type="button" class="btn-secondary" (click)="ref.close(false)">
            {{ data.cancelarTexto }}
          </button>
        }
        <button type="button" class="btn-primary" (click)="ref.close(true)" cdkFocusInitial>
          {{ data.aceptarTexto || 'Entendido' }}
        </button>
      </div>
    </div>
  `,
  styles: [
    `
      .aviso { padding: 20px 22px 16px; max-width: 520px; color: var(--em-text, #103847); }
      .aviso__head { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
      .aviso__head h2 { margin: 0; font-size: 1.15rem; font-weight: 700; }
      .aviso--info mat-icon { color: var(--em-brand-navy, #0066cc); }
      .aviso--warning mat-icon { color: var(--em-brand-gold, #a37f3e); }
      .aviso--error mat-icon { color: var(--em-brand-red, #dd0a1e); }
      .aviso__msg { margin: 0 0 10px; line-height: 1.45; white-space: pre-line; }
      .aviso__detalle { margin: 0 0 10px; padding-left: 18px; list-style: disc; line-height: 1.5;
        max-height: 40vh; overflow-y: auto; word-break: break-word; }
      .aviso__nota { margin: 0 0 6px; font-size: 0.85rem; opacity: 0.75; line-height: 1.4; }
      .aviso__acciones { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 10px; margin-top: 16px; }
    `,
  ],
})
export class AvisoDialogComponent {
  readonly data = inject<AvisoDialogData>(MAT_DIALOG_DATA);
  readonly ref = inject<MatDialogRef<AvisoDialogComponent, boolean>>(MatDialogRef);

  get icono(): string {
    switch (this.data.tipo) {
      case 'error':
        return 'error';
      case 'warning':
        return 'warning';
      default:
        return 'info';
    }
  }
}

/** Abre el aviso y emite true solo si el usuario pulsó el botón de aceptar. */
export function abrirAviso(dialog: MatDialog, data: AvisoDialogData): Observable<boolean> {
  return dialog
    .open<AvisoDialogComponent, AvisoDialogData, boolean>(AvisoDialogComponent, {
      data,
      autoFocus: false,
      maxWidth: '92vw',
      disableClose: !!data.cancelarTexto,
    })
    .afterClosed()
    .pipe(map((r) => r === true));
}
