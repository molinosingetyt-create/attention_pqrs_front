import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule, DatePipe, DecimalPipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { finalize } from 'rxjs';
import { environment } from '@env/environment';
import { AuthService } from '@app/core/services/auth.service';
import { PqrsService } from '@app/core/services/pqrs.service';
import { UsuarioService } from '@app/core/services/usuario.service';
import {
  IMAGE_ACCEPT,
  validarFotoEvidencia,
  validarFotoOriginal,
} from '@app/core/utils/upload-validation';
import { optimizarFoto } from '@app/core/utils/optimizar-foto';
import { Inconformidad, PQRSDetail, TIPOS_EVIDENCIA_LABELS, TipoEvidencia, TipoPQRS, Usuario, CategoriaProducto, ProductoCatalogo } from '@app/core/models/api.models';
import { P } from '@app/core/permissions';
import { CatalogoProductosService } from '@app/core/services/catalogo-productos.service';

type ProductoDraft = {
  categoria_id: number | null;
  producto_catalogo_id: number | null;
  cantidad: number;
  numero_factura: string;
  lote: string;
  comentario: string;
};

const TIPOS_PRODUCTO_MOTIVO_OPCIONALES: ReadonlySet<TipoPQRS> = new Set([
  'QUEJA',
  'SUGERENCIA',
  'OTRO',
]);

const emptyNuevoProducto = (): ProductoDraft => ({
  categoria_id: null,
  producto_catalogo_id: null,
  cantidad: 1,
  numero_factura: '',
  lote: '',
  comentario: '',
});

@Component({
  selector: 'app-pqrs-detail',
  standalone: true,
  styles: [`
    .btn-spinner { display: inline-block; vertical-align: middle; margin-right: 0.375rem; }
    .btn-spinner ::ng-deep circle { stroke: currentColor !important; }
  `],
  imports: [CommonModule, FormsModule, ReactiveFormsModule, RouterLink, MatIconModule, MatProgressBarModule, MatProgressSpinnerModule, DatePipe, DecimalPipe],
  template: `
    <div *ngIf="pqrs() as p" class="space-y-6">
      <a routerLink="/pqrs" class="text-brand hover:underline flex items-center">
        <mat-icon>arrow_back</mat-icon> Volver al listado
      </a>

      <!-- Edición PQRS -->
      <div *ngIf="editMode() && puedeEditarPQRS()" class="card border border-[rgba(0,102,204,0.25)]">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h3 class="font-semibold text-gray-800">Editar / Gestionar PQRS</h3>
            <p class="text-xs text-gray-500">
              Puedes modificar los datos de cualquier PQRS si tienes permiso de edición.
            </p>
          </div>
          <button
            type="button"
            class="btn-secondary"
            (click)="toggleEdit(false)">
            <mat-icon>close</mat-icon> Cerrar edición
          </button>
        </div>

        <p *ngIf="pqrsEsTerminal(p)" class="text-sm text-gray-600 mt-3">
          Esta PQRS está cerrada o rechazada; no se permite modificar.
        </p>

        <form
          *ngIf="!pqrsEsTerminal(p)"
          [formGroup]="editForm"
          (ngSubmit)="guardarCambios()"
          class="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
          <div class="field">
            <label class="block text-sm font-medium mb-1">Estado</label>
            <select class="input" formControlName="estado">
              <option *ngIf="p.estado === 'BOCETO'" value="BOCETO">Boceto</option>
              <option value="ABIERTA" [disabled]="!puedeSalirDeBoceto(p)">Abierta</option>
              <option value="EN_PROCESO" [disabled]="p.estado === 'BOCETO'">En proceso</option>
              <option value="CERRADA" [disabled]="p.estado === 'BOCETO'">Cerrada</option>
              <option value="RECHAZADA" [disabled]="!puedeSalirDeBoceto(p)">Rechazada</option>
              <option value="RECOGIDA" [disabled]="!puedeMarcarRecogida(p)">Recogida</option>
            </select>
            <p *ngIf="p.estado === 'BOCETO'" class="text-xs text-gray-500 mt-1">
              {{ puedeAprobarBoceto()
                ? 'Al pasarla a Abierta se notificará por correo al área responsable.'
                : 'Solo un administrador puede pasar este boceto a Abierta.' }}
            </p>
          </div>

          <div class="field">
            <label class="block text-sm font-medium mb-1">Vendedor</label>
            <select class="input" formControlName="vendedor_id">
              <option [ngValue]="null">—</option>
              <option *ngFor="let v of vendedores()" [ngValue]="v.id">{{ v.nombre }} · {{ v.email }}</option>
            </select>
          </div>

          <div class="field">
            <label class="block text-sm font-medium mb-1">Factura</label>
            <input class="input w-full" formControlName="numero_factura" />
          </div>

          <div class="field">
            <label class="block text-sm font-medium mb-1">Lote</label>
            <input class="input w-full" formControlName="lote" />
          </div>

          <div class="field md:col-span-2">
            <label class="block text-sm font-medium mb-1">Motivo</label>
            <select class="input" formControlName="inconformidad_id">
              <option [ngValue]="null">—</option>
              <option *ngFor="let inc of inconformidades()" [ngValue]="inc.id">
                {{ inc.area?.nombre }} · {{ inc.nombre }}
              </option>
            </select>
          </div>

          <div class="field md:col-span-2">
            <label class="block text-sm font-medium mb-1">Descripción / detalle</label>
            <textarea class="input w-full" rows="4" formControlName="descripcion"></textarea>
          </div>

          <div class="md:col-span-2 flex justify-end gap-2 pt-1">
            <button type="button" class="btn-secondary" (click)="resetEditForm(p)">
              Restablecer
            </button>
            <button type="submit" class="btn-primary">
              <mat-icon>save</mat-icon> Guardar cambios
            </button>
          </div>
        </form>
      </div>

      <div class="card">
        <div class="flex items-start justify-between flex-wrap gap-3">
          <div>
            <h2 class="text-2xl font-bold">{{ p.radicado }} · {{ p.tipo }}</h2>
            <p class="text-sm text-gray-500">Creada el {{ p.fecha_creacion | date:'medium' }}</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button
              *ngIf="puedeEditarPQRS() && !pqrsEsTerminal(p)"
              type="button"
              class="btn-secondary text-sm"
              (click)="toggleEdit(!editMode())">
              <mat-icon>{{ editMode() ? 'close' : 'edit' }}</mat-icon>
              {{ editMode() ? 'Cerrar edición' : 'Editar' }}
            </button>
            <button *ngIf="puedeDescargarPdf()" type="button" class="btn-secondary text-sm" (click)="descargarPdf()">
              <mat-icon>picture_as_pdf</mat-icon>
              Descargar PDF
            </button>
            <span class="badge text-base"
                  [class.badge-pending]="p.estado === 'BOCETO'"
                  [class.badge-open]="p.estado === 'ABIERTA'"
                  [class.badge-progress]="p.estado === 'EN_PROCESO'"
                  [class.badge-closed]="p.estado === 'CERRADA'"
                  [class.badge-rejected]="p.estado === 'RECHAZADA'" [class.badge-picked]="p.estado === 'RECOGIDA'">
              {{ p.estado }}
            </span>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6">
          <div>
            <h3 class="font-semibold mb-2 text-gray-700">Cliente</h3>
            <div class="text-sm space-y-1">
              <div><strong>Nombre:</strong> {{ p.cliente.nombre }} {{ p.cliente.apellidos }}</div>
              <div><strong>NIT:</strong> {{ p.cliente.nit }}</div>
              <div><strong>Teléfono:</strong> {{ p.cliente.telefono || '—' }}</div>
              <div><strong>Correo:</strong> {{ p.cliente.correo || '—' }}</div>
              <div><strong>Ciudad:</strong> {{ p.cliente.ciudad || '—' }}</div>
            </div>
          </div>
          <div>
            <h3 class="font-semibold mb-2 text-gray-700">Detalles</h3>
            <div class="text-sm space-y-1">
              <div><strong>Factura:</strong> {{ p.numero_factura || '—' }}</div>
              <div><strong>Lote:</strong> {{ p.lote || '—' }}</div>
              <div>
                <strong>Motivo:</strong>
                <ng-container *ngIf="p.inconformidad; else sinInc">
                  {{ p.inconformidad.nombre }}
                  <span *ngIf="p.inconformidad.descripcion" class="text-gray-600">
                    ({{ p.inconformidad.descripcion }})
                  </span>
                  <span *ngIf="p.inconformidad.area" class="text-xs text-gray-500 block mt-1">
                    Área: {{ p.inconformidad.area.nombre }}
                  </span>
                </ng-container>
                <ng-template #sinInc>—</ng-template>
              </div>
              <div><strong>Vendedor:</strong> {{ p.vendedor?.nombre || '—' }}</div>
            </div>
          </div>
          <div class="md:col-span-2">
            <h3 class="font-semibold mb-2 text-gray-700">Descripción</h3>
            <p class="text-sm whitespace-pre-line">{{ p.descripcion || 'Sin descripción.' }}</p>
          </div>
        </div>
      </div>

      <div
        *ngIf="!productosFotosCompletas(p) && !pqrsEsTerminal(p)"
        class="card border border-amber-200 bg-amber-50 text-amber-900 text-sm">
        Faltan fotos obligatorias por producto. Debes cargar <strong>Por no conformidad</strong> y
        <strong>Foto del lote</strong> para cada producto antes de continuar el proceso.
      </div>

      <!-- Productos -->
      <div class="card">
        <div class="flex items-center justify-between gap-2 mb-3 flex-wrap">
          <h3 class="font-semibold mb-0">Productos ({{ p.productos.length }})</h3>
          <button
            *ngIf="puedeEditarProductos(p)"
            type="button"
            class="btn-secondary text-sm"
            (click)="toggleNuevoProducto()">
            <mat-icon>{{ mostrandoNuevoProducto() ? 'close' : 'add' }}</mat-icon>
            {{ mostrandoNuevoProducto() ? 'Cancelar' : 'Agregar producto' }}
          </button>
        </div>

        <div
          *ngIf="mostrandoNuevoProducto() && puedeEditarProductos(p)"
          class="border border-dashed border-brand/40 rounded-lg p-4 mb-4 bg-brand/5 space-y-3">
          <p class="text-sm text-gray-600">Nuevo producto para esta PQRS</p>
          <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-sm">
            <div>
              <label class="block text-xs text-gray-500 mb-1">Categoría</label>
              <select
                class="input text-sm w-full"
                [ngModel]="nuevoProducto().categoria_id"
                [ngModelOptions]="{standalone: true}"
                (ngModelChange)="onNuevoCategoriaChange($event)">
                <option [ngValue]="null">— Seleccione —</option>
                <option *ngFor="let c of categorias()" [ngValue]="c.id">{{ c.nombre }}</option>
              </select>
            </div>
            <div>
              <label class="block text-xs text-gray-500 mb-1">Producto</label>
              <select
                class="input text-sm w-full"
                [ngModel]="nuevoProducto().producto_catalogo_id"
                [ngModelOptions]="{standalone: true}"
                (ngModelChange)="patchNuevoProducto('producto_catalogo_id', $event)">
                <option [ngValue]="null">— Seleccione —</option>
                <option *ngFor="let pr of opcionesNuevo()" [ngValue]="pr.id">{{ pr.nombre }}</option>
              </select>
            </div>
            <div>
              <label class="block text-xs text-gray-500 mb-1">Cantidad</label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                class="input text-sm w-full"
                [ngModel]="nuevoProducto().cantidad"
                [ngModelOptions]="{standalone: true}"
                (ngModelChange)="patchNuevoProducto('cantidad', $event)" />
            </div>
            <div>
              <label class="block text-xs text-gray-500 mb-1">Factura</label>
              <input
                class="input text-sm w-full"
                [ngModel]="nuevoProducto().numero_factura"
                [ngModelOptions]="{standalone: true}"
                (ngModelChange)="patchNuevoProducto('numero_factura', $event)" />
            </div>
            <div>
              <label class="block text-xs text-gray-500 mb-1">Lote</label>
              <input
                class="input text-sm w-full"
                [ngModel]="nuevoProducto().lote"
                [ngModelOptions]="{standalone: true}"
                (ngModelChange)="patchNuevoProducto('lote', $event)" />
            </div>
            <div class="md:col-span-2 xl:col-span-3">
              <label class="block text-xs text-gray-500 mb-1">Comentario</label>
              <input
                class="input text-sm w-full"
                [ngModel]="nuevoProducto().comentario"
                [ngModelOptions]="{standalone: true}"
                (ngModelChange)="patchNuevoProducto('comentario', $event)" />
            </div>
          </div>
          <div class="flex justify-end">
            <button
              type="button"
              class="btn-primary text-sm"
              [disabled]="savingNuevoProducto()"
              (click)="guardarNuevoProducto()">
              <mat-icon>save</mat-icon>
              Guardar nuevo producto
            </button>
          </div>
        </div>

        <div class="space-y-4">
          <div *ngFor="let prod of p.productos" class="border border-border rounded-lg p-4">
            <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-sm mb-4">
              <ng-container *ngIf="puedeEditarProductos(p) && draftProducto(prod.id!); else soloLecturaProd">
                <div>
                  <label class="block text-xs text-gray-500 mb-1">Categoría</label>
                  <select
                    class="input text-sm w-full"
                    [ngModel]="draftProducto(prod.id!)!.categoria_id"
                    [ngModelOptions]="{standalone: true}"
                    (ngModelChange)="onDraftCategoriaChange(prod.id!, $event)">
                    <option [ngValue]="null">— Seleccione —</option>
                    <option *ngFor="let c of categorias()" [ngValue]="c.id">{{ c.nombre }}</option>
                  </select>
                </div>
                <div>
                  <label class="block text-xs text-gray-500 mb-1">Producto</label>
                  <select
                    class="input text-sm w-full"
                    [ngModel]="draftProducto(prod.id!)!.producto_catalogo_id"
                    [ngModelOptions]="{standalone: true}"
                    (ngModelChange)="patchProductoDraft(prod.id!, 'producto_catalogo_id', $event)">
                    <option [ngValue]="null">— Seleccione —</option>
                    <option *ngFor="let pr of opcionesProducto(prod.id!)" [ngValue]="pr.id">{{ pr.nombre }}</option>
                  </select>
                </div>
                <div>
                  <label class="block text-xs text-gray-500 mb-1">Cantidad</label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    class="input text-sm w-full"
                    [ngModel]="draftProducto(prod.id!)!.cantidad"
                    [ngModelOptions]="{standalone: true}"
                    (ngModelChange)="patchProductoDraft(prod.id!, 'cantidad', $event)" />
                </div>
                <div>
                  <label class="block text-xs text-gray-500 mb-1">Factura</label>
                  <input
                    class="input text-sm w-full"
                    [ngModel]="draftProducto(prod.id!)!.numero_factura"
                    [ngModelOptions]="{standalone: true}"
                    (ngModelChange)="patchProductoDraft(prod.id!, 'numero_factura', $event)" />
                </div>
                <div>
                  <label class="block text-xs text-gray-500 mb-1">Lote</label>
                  <input
                    class="input text-sm w-full"
                    [ngModel]="draftProducto(prod.id!)!.lote"
                    [ngModelOptions]="{standalone: true}"
                    (ngModelChange)="patchProductoDraft(prod.id!, 'lote', $event)" />
                </div>
                <div class="md:col-span-2 xl:col-span-3">
                  <label class="block text-xs text-gray-500 mb-1">Comentario</label>
                  <input
                    class="input text-sm w-full"
                    [ngModel]="draftProducto(prod.id!)!.comentario"
                    [ngModelOptions]="{standalone: true}"
                    (ngModelChange)="patchProductoDraft(prod.id!, 'comentario', $event)" />
                </div>
                <div class="md:col-span-2 xl:col-span-4 flex justify-end gap-2 flex-wrap">
                  <button
                    type="button"
                    class="btn-text-danger text-sm"
                    [disabled]="deletingProductoId() === prod.id || !puedeEliminarProducto(p)"
                    [title]="puedeEliminarProducto(p) ? 'Quitar producto' : 'No se puede quitar el último producto en este tipo de PQRS'"
                    (click)="eliminarProducto(prod.id!)">
                    <mat-icon>delete</mat-icon>
                    Quitar producto
                  </button>
                  <button
                    type="button"
                    class="btn-primary text-sm"
                    [disabled]="savingProductoId() === prod.id"
                    (click)="guardarProducto(prod.id!)">
                    <mat-icon>save</mat-icon>
                    Guardar producto
                  </button>
                </div>
              </ng-container>

              <ng-template #soloLecturaProd>
                <div>
                  <strong>Producto:</strong> {{ prod.nombre_producto }}
                  <div *ngIf="prod.categoria_nombre" class="text-xs text-gray-500">
                    {{ prod.categoria_nombre }}
                  </div>
                </div>
                <div><strong>Cantidad:</strong> {{ prod.cantidad | number:'1.0-2' }}</div>
                <div><strong>Factura:</strong> {{ prod.numero_factura || '—' }}</div>
                <div><strong>Lote:</strong> {{ prod.lote || '—' }}</div>
                <div *ngIf="prod.comentario" class="md:col-span-2 xl:col-span-4">
                  <strong>Comentario:</strong> {{ prod.comentario }}
                </div>
              </ng-template>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div *ngFor="let tipo of tiposEvidencia" class="border border-gray-100 rounded-lg p-3">
                <div class="flex items-center justify-between gap-2 mb-2">
                  <span class="text-sm font-medium text-gray-700">{{ TIPOS_EVIDENCIA_LABELS[tipo] }}</span>
                  <span
                    class="text-xs px-2 py-0.5 rounded-full"
                    [class.bg-green-100]="evidenciaProducto(prod, tipo)"
                    [class.text-green-700]="evidenciaProducto(prod, tipo)"
                    [class.bg-red-100]="!evidenciaProducto(prod, tipo)"
                    [class.text-red-700]="!evidenciaProducto(prod, tipo)">
                    {{ evidenciaProducto(prod, tipo) ? 'Cargada' : 'Obligatoria' }}
                  </span>
                </div>

                <div *ngIf="evidenciaProducto(prod, tipo) as ev; else sinFoto">
                  <a [href]="fullUrl(ev.archivo_url)" target="_blank" class="text-brand hover:underline text-sm inline-flex items-center gap-1">
                    <mat-icon style="font-size:18px">image</mat-icon>
                    {{ ev.nombre_original || ev.titulo || 'Ver foto' }}
                  </a>
                  <div class="text-xs text-gray-400 mt-1">{{ ev.fecha_subida | date:'short' }}</div>
                </div>

                <ng-template #sinFoto>
                  <p class="text-xs text-gray-500 mb-2">Falta subir esta foto obligatoria.</p>
                </ng-template>

                <label
                  *ngIf="puedeSubirEvidencia() && !pqrsEsTerminal(p) && prod.id"
                  class="btn-secondary cursor-pointer inline-flex mt-2 text-xs">
                  <mat-icon style="font-size:16px">upload</mat-icon>
                  {{ evidenciaProducto(prod, tipo) ? 'Reemplazar foto' : 'Subir foto' }}
                  <input
                    type="file"
                    [accept]="IMAGE_ACCEPT"
                    hidden
                    (change)="subirEvidenciaProducto($event, prod.id!, tipo)" />
                </label>
              </div>
            </div>

            <!-- Análisis y asignación de responsabilidad (por producto) -->
            <div *ngIf="prod.id" class="mt-4 pt-4 border-t border-gray-100">
              <h4 class="text-sm font-semibold text-gray-700 mb-1">Análisis y asignación de responsabilidad</h4>
              <p *ngIf="prod.area_responsable_nombre" class="text-xs text-gray-500 mb-3">
                Área responsable: <strong>{{ prod.area_responsable_nombre }}</strong>
                <span *ngIf="!puedeGestionarAnalisisProducto(p, prod)"> · Solo usuarios de esta área pueden editar.</span>
              </p>
              <p *ngIf="!prod.area_responsable_nombre" class="text-xs text-gray-500 mb-3">
                Este producto no tiene un motivo con área responsable asignada.
              </p>

              <ng-container *ngIf="prod.analisis as analisis">
                <div *ngIf="!puedeGestionarAnalisisProducto(p, prod)" class="space-y-2 mb-2">
                  <div class="flex flex-wrap items-center gap-3 text-sm">
                    <span class="badge" [class.badge-closed]="analisis.procedente" [class.badge-rejected]="!analisis.procedente">
                      {{ analisis.procedente ? 'Procedente' : 'No procedente' }}
                    </span>
                    <span class="text-xs text-gray-500">
                      {{ analisis.fecha_actualizacion | date:'short' }}
                      <span *ngIf="analisis.usuario_nombre"> · {{ analisis.usuario_nombre }}</span>
                    </span>
                  </div>
                  <p class="text-sm whitespace-pre-line">{{ analisis.comentario }}</p>
                </div>
              </ng-container>

              <form
                *ngIf="puedeGestionarAnalisisProducto(p, prod)"
                (ngSubmit)="guardarAnalisisProducto(prod.id!)"
                class="space-y-3">
                <div class="flex flex-wrap gap-6">
                  <label class="inline-flex items-center gap-2 cursor-pointer text-sm">
                    <input
                      type="checkbox"
                      class="input-checkbox-rounded"
                      [checked]="analisisDraft(prod.id!).procedente === true"
                      (change)="setAnalisisProcedente(prod.id!, true)" />
                    Procedente
                  </label>
                  <label class="inline-flex items-center gap-2 cursor-pointer text-sm">
                    <input
                      type="checkbox"
                      class="input-checkbox-rounded"
                      [checked]="analisisDraft(prod.id!).procedente === false"
                      (change)="setAnalisisProcedente(prod.id!, false)" />
                    No procedente
                  </label>
                </div>
                <p *ngIf="analisisSubmitted(prod.id!) && analisisDraft(prod.id!).procedente === null"
                   class="text-xs text-danger">
                  Debes seleccionar Procedente o No procedente.
                </p>

                <div>
                  <label class="label">Comentario *</label>
                  <textarea rows="3" class="input w-full"
                            [ngModel]="analisisDraft(prod.id!).comentario"
                            [ngModelOptions]="{standalone: true}"
                            (ngModelChange)="patchAnalisisComentario(prod.id!, $event)"
                            placeholder="Detalle del análisis y asignación de responsabilidad..."></textarea>
                  <p *ngIf="analisisSubmitted(prod.id!) && !analisisDraft(prod.id!).comentario.trim()"
                     class="text-xs text-danger mt-1">
                    El comentario es obligatorio.
                  </p>
                </div>

                <mat-progress-bar *ngIf="analisisSavingProductoId() === prod.id" mode="indeterminate"></mat-progress-bar>
                <div class="flex justify-end">
                  <button type="submit" class="btn-primary text-sm" [disabled]="analisisSavingProductoId() !== null">
                    <mat-spinner *ngIf="analisisSavingProductoId() === prod.id; else iconAnalisis" diameter="18" class="btn-spinner"></mat-spinner>
                    <ng-template #iconAnalisis><mat-icon>save</mat-icon></ng-template>
                    {{ analisisSavingProductoId() === prod.id ? 'Guardando...' : 'Guardar análisis' }}
                  </button>
                </div>
              </form>

              <p *ngIf="!puedeGestionarAnalisisProducto(p, prod) && !prod.analisis"
                 class="text-sm text-gray-500">
                Aún no se ha registrado el análisis de responsabilidad.
              </p>
            </div>
          </div>

          <p *ngIf="!p.productos.length" class="text-center text-gray-400 text-sm py-3">
            Sin productos.
          </p>
        </div>
      </div>

      <!-- Seguimientos -->
      <div class="card">
        <h3 class="font-semibold mb-3">Historial / Seguimiento</h3>
        <p *ngIf="pqrsEsTerminal(p) && !soloRecogida(p)" class="text-sm text-gray-600 mb-4">
          Esta PQRS está {{ p.estado === 'RECHAZADA' ? 'rechazada' : 'cerrada' }}; el historial queda en solo lectura.
        </p>
        <p *ngIf="soloRecogida(p) && puedeGestionarSeguimiento()" class="text-sm text-gray-600 mb-4">
          Esta PQRS está cerrada; solo puede marcarse como recogida (una única vez).
        </p>
        <form *ngIf="puedeGestionarSeguimiento() && (!pqrsEsTerminal(p) || soloRecogida(p))" [formGroup]="segForm" (ngSubmit)="addSeguimiento()"
              class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 mb-4">
          <select class="input" formControlName="estado">
            <option *ngIf="p.estado === 'BOCETO'" value="BOCETO">Boceto</option>
            <option value="ABIERTA" [disabled]="!puedeSalirDeBoceto(p) || soloRecogida(p)">Abierta</option>
            <option value="EN_PROCESO" [disabled]="p.estado === 'BOCETO' || soloRecogida(p)">En proceso</option>
            <option value="CERRADA" [disabled]="p.estado === 'BOCETO' || soloRecogida(p)">Cerrada</option>
            <option value="RECHAZADA" [disabled]="!puedeSalirDeBoceto(p) || soloRecogida(p)">Rechazada</option>
            <option value="RECOGIDA" [disabled]="!puedeMarcarRecogida(p)">Recogida</option>
          </select>
          <input class="input sm:col-span-1 lg:col-span-2" formControlName="descripcion"
                 placeholder="Descripción del seguimiento..." />
          <button type="submit" class="btn-primary sm:col-span-2 lg:col-span-1" [disabled]="segSaving()">
            <mat-spinner *ngIf="segSaving()" diameter="18" class="btn-spinner"></mat-spinner>
            {{ segSaving() ? 'Guardando...' : 'Agregar seguimiento' }}
          </button>
          <div *ngIf="segSaving()" class="sm:col-span-2 lg:col-span-4">
            <mat-progress-bar mode="indeterminate"></mat-progress-bar>
          </div>
        </form>
        <p *ngIf="!puedeGestionarSeguimiento() && !pqrsEsTerminal(p)" class="text-sm text-gray-500 mb-4">
          El historial de seguimiento lo gestionan administración o administrativo comercial.
        </p>

        <ol class="relative timeline-line">
          <li *ngFor="let s of p.seguimientos" class="ms-4 pb-4">
            <div class="timeline-dot"></div>
            <div class="flex items-center gap-2 text-sm">
              <span class="badge"
                    [class.badge-pending]="s.estado === 'BOCETO'"
                    [class.badge-open]="s.estado === 'ABIERTA'"
                    [class.badge-progress]="s.estado === 'EN_PROCESO'"
                    [class.badge-closed]="s.estado === 'CERRADA'"
                    [class.badge-rejected]="s.estado === 'RECHAZADA'" [class.badge-picked]="s.estado === 'RECOGIDA'">{{ s.estado }}</span>
              <span class="text-xs text-gray-500">
                {{ s.fecha | date:'short' }} · {{ s.usuario_nombre || 'Sistema' }}
              </span>
            </div>
            <p class="text-sm mt-1">{{ s.descripcion || '—' }}</p>
          </li>
        </ol>
      </div>

      <!-- Satisfacción del cliente -->
      <div class="card">
        <h3 class="font-semibold mb-4">Satisfacción del cliente</h3>

        <ng-container *ngIf="p.satisfaccion_cliente as sat">
          <div class="space-y-4">
            <div>
              <p class="text-sm text-gray-700 mb-1">
                La respuesta, dada a su requerimiento cumplió sus expectativas:
              </p>
              <p class="font-medium">{{ sat.expectativa_cumplida ? 'Sí' : 'No' }}</p>
            </div>
            <div *ngIf="sat.comentarios">
              <p class="text-sm text-gray-700 mb-1">Comentarios:</p>
              <p class="text-sm whitespace-pre-line">{{ sat.comentarios }}</p>
            </div>
            <p class="text-xs text-gray-500">
              {{ sat.fecha_actualizacion | date:'short' }}
              <span *ngIf="sat.usuario_nombre"> · {{ sat.usuario_nombre }}</span>
            </p>
          </div>
        </ng-container>

        <form
          *ngIf="puedeGestionarSatisfaccion(p) && !p.satisfaccion_cliente"
          [formGroup]="satisfaccionForm"
          (ngSubmit)="guardarSatisfaccion()"
          class="space-y-5">
          <div>
            <p class="text-sm font-medium text-gray-800 mb-3">
              La respuesta, dada a su requerimiento cumplió sus expectativas *
            </p>
            <div class="flex flex-wrap gap-4">
              <label class="inline-flex items-center gap-2 cursor-pointer text-sm">
                <input type="radio" formControlName="expectativa_cumplida" [value]="true" class="input-checkbox-rounded" />
                Sí
              </label>
              <label class="inline-flex items-center gap-2 cursor-pointer text-sm">
                <input type="radio" formControlName="expectativa_cumplida" [value]="false" class="input-checkbox-rounded" />
                No
              </label>
            </div>
            <p *ngIf="satisfaccionSubmitted() && satisfaccionForm.get('expectativa_cumplida')?.invalid"
               class="text-xs text-danger mt-1">
              Debes seleccionar Sí o No.
            </p>
          </div>

          <div>
            <label class="label">Comentarios</label>
            <textarea
              rows="3"
              class="input w-full"
              formControlName="comentarios"
              placeholder="Observaciones adicionales (opcional)"></textarea>
          </div>

          <mat-progress-bar *ngIf="satisfaccionSaving()" mode="indeterminate"></mat-progress-bar>
          <div class="flex justify-end">
            <button type="submit" class="btn-primary" [disabled]="satisfaccionSaving()">
              <mat-spinner *ngIf="satisfaccionSaving(); else iconSatisfaccion" diameter="18" class="btn-spinner"></mat-spinner>
              <ng-template #iconSatisfaccion><mat-icon>save</mat-icon></ng-template>
              {{ satisfaccionSaving() ? 'Guardando...' : 'Guardar satisfacción' }}
            </button>
          </div>
        </form>

        <p *ngIf="!puedeGestionarSatisfaccion(p) && !p.satisfaccion_cliente"
           class="text-sm text-gray-500">
          Aún no se ha registrado la satisfacción del cliente.
        </p>
      </div>
    </div>
  `,
})
export class PqrsDetailComponent implements OnInit {
  protected readonly TIPOS_EVIDENCIA_LABELS = TIPOS_EVIDENCIA_LABELS;
  protected readonly tiposEvidencia: TipoEvidencia[] = ['NO_CONFORMIDAD', 'FOTO_LOTE'];
  protected readonly IMAGE_ACCEPT = IMAGE_ACCEPT;

  private route = inject(ActivatedRoute);
  private svc = inject(PqrsService);
  private catalogo = inject(CatalogoProductosService);
  private usuarios = inject(UsuarioService);
  private fb = inject(FormBuilder);
  private snack = inject(MatSnackBar);
  protected auth = inject(AuthService);

  protected pqrs = signal<PQRSDetail | null>(null);
  protected editMode = signal(false);
  protected analisisDrafts = signal<Record<number, { procedente: boolean | null; comentario: string }>>({});
  protected analisisSubmittedIds = signal<Set<number>>(new Set());
  protected analisisSavingProductoId = signal<number | null>(null);
  protected satisfaccionSubmitted = signal(false);
  protected satisfaccionSaving = signal(false);
  protected segSaving = signal(false);
  protected savingProductoId = signal<number | null>(null);
  protected deletingProductoId = signal<number | null>(null);
  protected productDrafts = signal<Record<number, ProductoDraft>>({});
  protected opcionesByProductoId = signal<Record<number, ProductoCatalogo[]>>({});
  protected categorias = signal<CategoriaProducto[]>([]);
  protected mostrandoNuevoProducto = signal(false);
  protected nuevoProducto = signal<ProductoDraft>(emptyNuevoProducto());
  protected opcionesNuevo = signal<ProductoCatalogo[]>([]);
  protected savingNuevoProducto = signal(false);
  protected vendedores = signal<Usuario[]>([]);
  protected inconformidades = signal<Inconformidad[]>([]);

  protected puedeEditarPQRS = (): boolean => this.auth.can(P.PQRS_EDITAR);
  protected puedeDescargarPdf = (): boolean => this.auth.can(P.PQRS_DESCARGAR_PDF);
  protected puedeGestionarSeguimiento = (): boolean => this.auth.can(P.PQRS_SEGUIMIENTO_CREAR);
  protected puedeAprobarBoceto = (): boolean => this.auth.can(P.PQRS_APROBAR_BOCETO);

  /** Un boceto solo sale a Abierta/Rechazada con permiso de aprobación. */
  protected puedeSalirDeBoceto(p: PQRSDetail): boolean {
    return p.estado !== 'BOCETO' || this.puedeAprobarBoceto();
  }
  protected puedeSubirEvidencia = (): boolean =>
    this.editMode() && (this.auth.can(P.PQRS_EVIDENCIA_SUBIR) || this.auth.can(P.PQRS_EDITAR));

  protected puedeEditarProductos(p: PQRSDetail): boolean {
    return this.editMode() && this.puedeEditarPQRS() && !this.pqrsEsTerminal(p);
  }

  protected puedeEliminarProducto(p: PQRSDetail): boolean {
    if (!this.puedeEditarProductos(p)) return false;
    if (TIPOS_PRODUCTO_MOTIVO_OPCIONALES.has(p.tipo)) return true;
    return p.productos.length > 1;
  }

  protected opcionesProducto(productoId: number): ProductoCatalogo[] {
    return this.opcionesByProductoId()[productoId] || [];
  }

  protected draftProducto(productoId: number): ProductoDraft | null {
    return this.productDrafts()[productoId] ?? null;
  }

  protected patchProductoDraft(
    productoId: number,
    field: keyof ProductoDraft,
    value: string | number | null
  ): void {
    const current = this.productDrafts()[productoId];
    if (!current) return;
    this.productDrafts.update((m) => ({
      ...m,
      [productoId]: { ...current, [field]: value },
    }));
  }

  protected onDraftCategoriaChange(productoId: number, categoriaId: number | null): void {
    this.patchProductoDraft(productoId, 'categoria_id', categoriaId);
    this.patchProductoDraft(productoId, 'producto_catalogo_id', null);
    if (!categoriaId) {
      this.opcionesByProductoId.update((m) => {
        const n = { ...m };
        delete n[productoId];
        return n;
      });
      return;
    }
    this.catalogo.productosPorCategoria(categoriaId, true).subscribe({
      next: (list) =>
        this.opcionesByProductoId.update((m) => ({ ...m, [productoId]: list })),
      error: () =>
        this.opcionesByProductoId.update((m) => ({ ...m, [productoId]: [] })),
    });
  }

  protected patchNuevoProducto(field: keyof ProductoDraft, value: string | number | null): void {
    this.nuevoProducto.update((d) => ({ ...d, [field]: value }));
  }

  protected onNuevoCategoriaChange(categoriaId: number | null): void {
    this.nuevoProducto.update((d) => ({
      ...d,
      categoria_id: categoriaId,
      producto_catalogo_id: null,
    }));
    if (!categoriaId) {
      this.opcionesNuevo.set([]);
      return;
    }
    this.catalogo.productosPorCategoria(categoriaId, true).subscribe({
      next: (list) => this.opcionesNuevo.set(list),
      error: () => this.opcionesNuevo.set([]),
    });
  }

  protected toggleNuevoProducto(): void {
    const next = !this.mostrandoNuevoProducto();
    this.mostrandoNuevoProducto.set(next);
    if (next) {
      this.nuevoProducto.set(emptyNuevoProducto());
      this.opcionesNuevo.set([]);
    }
  }

  protected puedeGestionarAnalisisProducto(
    p: PQRSDetail,
    prod: PQRSDetail['productos'][number]
  ): boolean {
    if (p.estado === 'RECHAZADA') return false;
    const areaCodigo = prod.area_responsable_codigo;
    const rol = this.auth.currentUser()?.rol;
    if (!areaCodigo || !rol) return false;
    if (rol === 'ADMINISTRADOR') return true;
    // Administrativo comercial y administrador de sede: todas las áreas excepto CALIDAD.
    if (rol === 'ADMINISTRATIVO_COMERCIAL' || rol === 'ADMINISTRADOR_SEDE') {
      return areaCodigo !== 'CALIDAD';
    }
    // En PQRS cerrada, del resto de roles solo CALIDAD y LOGISTICA siguen gestionando su área.
    if (p.estado === 'CERRADA' && rol !== 'CALIDAD' && rol !== 'LOGISTICA') return false;
    return rol === areaCodigo;
  }

  /** La encuesta queda disponible en cualquier estado hasta que se registra; luego es solo lectura. */
  protected puedeGestionarSatisfaccion(p: PQRSDetail): boolean {
    if (p.satisfaccion_cliente) return false;
    const rol = this.auth.currentUser()?.rol;
    return rol === 'ADMINISTRADOR' || rol === 'ADMINISTRATIVO_COMERCIAL' || rol === 'ADMINISTRADOR_SEDE';
  }

  protected evidenciaProducto(prod: PQRSDetail['productos'][number], tipo: TipoEvidencia) {
    return (prod.evidencias || []).find((e) => e.tipo === tipo) ?? null;
  }

  protected productosFotosCompletas(p: PQRSDetail): boolean {
    return p.productos.every((prod) =>
      this.tiposEvidencia.every((tipo) => !!this.evidenciaProducto(prod, tipo))
    );
  }

  /** Cerrada, o recogida después del cierre (conserva fecha de cierre). */
  protected pqrsCerrada(p: PQRSDetail): boolean {
    return p.estado === 'CERRADA' || (p.estado === 'RECOGIDA' && !!p.fecha_cierre);
  }

  protected pqrsEsTerminal(p: PQRSDetail): boolean {
    return p.estado === 'RECHAZADA' || this.pqrsCerrada(p);
  }

  /** El estado recogida se asigna una sola vez en la vida de la PQRS. */
  protected yaFueRecogida(p: PQRSDetail): boolean {
    return p.estado === 'RECOGIDA' || (p.seguimientos || []).some((s) => s.estado === 'RECOGIDA');
  }

  protected puedeMarcarRecogida(p: PQRSDetail): boolean {
    if (p.estado === 'BOCETO' || (this.pqrsEsTerminal(p) && !this.soloRecogida(p))) return false;
    return p.estado === 'RECOGIDA' || !this.yaFueRecogida(p);
  }

  /** PQRS cerrada que aún no se ha recogido: el único cambio posible es recogida. */
  protected soloRecogida(p: PQRSDetail): boolean {
    return p.estado === 'CERRADA' && !this.yaFueRecogida(p);
  }

  protected segForm = this.fb.nonNullable.group({
    estado: ['EN_PROCESO'],
    descripcion: [''],
  });

  protected satisfaccionForm = this.fb.group({
    expectativa_cumplida: [null as boolean | null, Validators.required],
    comentarios: [''],
  });

  protected editForm = this.fb.group({
    estado: ['EN_PROCESO'],
    descripcion: [''],
    numero_factura: [''],
    lote: [''],
    inconformidad_id: [null as number | null],
    vendedor_id: [null as number | null],
  });

  ngOnInit(): void {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    this.editMode.set(this.route.snapshot.queryParamMap.get('edit') === '1');
    this.load(id);
    this.loadCatalogos();
  }

  /** Recarga la PQRS; `onDone` se ejecuta al terminar (éxito o error). */
  load(id: number, onDone?: () => void): void {
    this.svc.detail(id).pipe(finalize(() => onDone?.())).subscribe((p) => {
      this.pqrs.set(p);
      this.resetEditForm(p);
      this.segForm.controls.estado.setValue(
        p.estado === 'BOCETO' ? 'BOCETO' : this.soloRecogida(p) ? 'RECOGIDA' : 'EN_PROCESO'
      );
      this.resetProductoDrafts(p);
      this.resetAnalisisDrafts(p);
      this.resetSatisfaccionForm(p);
    });
  }

  protected resetProductoDrafts(p: PQRSDetail): void {
    const drafts: Record<number, ProductoDraft> = {};
    for (const prod of p.productos) {
      if (!prod.id) continue;
      drafts[prod.id] = {
        categoria_id: prod.categoria_id ?? null,
        producto_catalogo_id: prod.producto_catalogo_id ?? null,
        cantidad: Number(prod.cantidad) || 1,
        numero_factura: prod.numero_factura || '',
        lote: prod.lote || '',
        comentario: prod.comentario || '',
      };
      if (prod.categoria_id) {
        this.catalogo.productosPorCategoria(prod.categoria_id, true).subscribe({
          next: (list) =>
            this.opcionesByProductoId.update((m) => ({ ...m, [prod.id!]: list })),
          error: () =>
            this.opcionesByProductoId.update((m) => ({ ...m, [prod.id!]: [] })),
        });
      }
    }
    this.productDrafts.set(drafts);
  }

  protected toggleEdit(value: boolean): void {
    this.editMode.set(value);
  }

  protected guardarProducto(productoId: number): void {
    const p = this.pqrs();
    const draft = this.productDrafts()[productoId];
    if (!p || !draft || !this.puedeEditarProductos(p)) return;

    const cantidad = Number(draft.cantidad);
    if (!draft.producto_catalogo_id) {
      this.snack.open('Selecciona un producto del catálogo.', 'Cerrar', { duration: 3000 });
      return;
    }
    if (!cantidad || cantidad <= 0) {
      this.snack.open('La cantidad debe ser mayor a 0.', 'Cerrar', { duration: 3000 });
      return;
    }
    if (!draft.numero_factura.trim() || !draft.lote.trim()) {
      this.snack.open('Factura y lote son obligatorios.', 'Cerrar', { duration: 3000 });
      return;
    }

    this.savingProductoId.set(productoId);
    this.svc
      .updateProducto(p.id, productoId, {
        producto_catalogo_id: draft.producto_catalogo_id,
        cantidad,
        numero_factura: draft.numero_factura.trim(),
        lote: draft.lote.trim(),
        comentario: draft.comentario.trim() || null,
      })
      .subscribe({
        next: () => {
          this.savingProductoId.set(null);
          this.snack.open('Producto actualizado', 'Cerrar', { duration: 2000 });
          this.load(p.id);
        },
        error: (e) => {
          this.savingProductoId.set(null);
          const msg = e?.error?.detail || 'No se pudo actualizar el producto';
          this.snack.open(String(msg), 'Cerrar', { duration: 3500 });
        },
      });
  }

  protected eliminarProducto(productoId: number): void {
    const p = this.pqrs();
    if (!p || !this.puedeEliminarProducto(p)) return;
    if (!confirm('¿Quitar este producto de la PQRS? Se eliminarán también sus fotos.')) return;

    this.deletingProductoId.set(productoId);
    this.svc.deleteProducto(p.id, productoId).subscribe({
      next: () => {
        this.deletingProductoId.set(null);
        this.snack.open('Producto eliminado', 'Cerrar', { duration: 2000 });
        this.load(p.id);
      },
      error: (e) => {
        this.deletingProductoId.set(null);
        const msg = e?.error?.detail || 'No se pudo eliminar el producto';
        this.snack.open(String(msg), 'Cerrar', { duration: 3500 });
      },
    });
  }

  protected guardarNuevoProducto(): void {
    const p = this.pqrs();
    const draft = this.nuevoProducto();
    if (!p || !this.puedeEditarProductos(p)) return;

    const cantidad = Number(draft.cantidad);
    if (!draft.producto_catalogo_id) {
      this.snack.open('Selecciona un producto del catálogo.', 'Cerrar', { duration: 3000 });
      return;
    }
    if (!cantidad || cantidad <= 0) {
      this.snack.open('La cantidad debe ser mayor a 0.', 'Cerrar', { duration: 3000 });
      return;
    }
    if (!draft.numero_factura.trim() || !draft.lote.trim()) {
      this.snack.open('Factura y lote son obligatorios.', 'Cerrar', { duration: 3000 });
      return;
    }

    const nombre =
      this.opcionesNuevo().find((x) => x.id === draft.producto_catalogo_id)?.nombre || '';

    this.savingNuevoProducto.set(true);
    this.svc
      .addProductos(p.id, [
        {
          nombre_producto: nombre,
          producto_catalogo_id: draft.producto_catalogo_id,
          cantidad,
          numero_factura: draft.numero_factura.trim(),
          lote: draft.lote.trim(),
          comentario: draft.comentario.trim() || null,
        },
      ])
      .subscribe({
        next: () => {
          this.savingNuevoProducto.set(false);
          this.mostrandoNuevoProducto.set(false);
          this.nuevoProducto.set(emptyNuevoProducto());
          this.opcionesNuevo.set([]);
          this.snack.open('Producto agregado', 'Cerrar', { duration: 2000 });
          this.load(p.id);
        },
        error: (e) => {
          this.savingNuevoProducto.set(false);
          const msg = e?.error?.detail || 'No se pudo agregar el producto';
          this.snack.open(String(msg), 'Cerrar', { duration: 3500 });
        },
      });
  }

  protected analisisDraft(productoId: number): { procedente: boolean | null; comentario: string } {
    return this.analisisDrafts()[productoId] ?? { procedente: null, comentario: '' };
  }

  protected setAnalisisProcedente(productoId: number, value: boolean): void {
    const current = this.analisisDraft(productoId);
    this.analisisDrafts.update((m) => ({
      ...m,
      [productoId]: { ...current, procedente: value },
    }));
  }

  protected patchAnalisisComentario(productoId: number, value: string): void {
    const current = this.analisisDraft(productoId);
    this.analisisDrafts.update((m) => ({
      ...m,
      [productoId]: { ...current, comentario: value },
    }));
  }

  protected analisisSubmitted(productoId: number): boolean {
    return this.analisisSubmittedIds().has(productoId);
  }

  protected resetAnalisisDrafts(p: PQRSDetail): void {
    const drafts: Record<number, { procedente: boolean | null; comentario: string }> = {};
    for (const prod of p.productos) {
      if (!prod.id) continue;
      const a = prod.analisis;
      drafts[prod.id] = {
        procedente: a ? a.procedente : null,
        comentario: a?.comentario ?? '',
      };
    }
    this.analisisDrafts.set(drafts);
    this.analisisSubmittedIds.set(new Set());
  }

  protected guardarAnalisisProducto(productoId: number): void {
    this.analisisSubmittedIds.update((s) => new Set(s).add(productoId));
    const p = this.pqrs();
    if (!p) return;
    const prod = p.productos.find((x) => x.id === productoId);
    if (!prod || !this.puedeGestionarAnalisisProducto(p, prod)) return;

    const draft = this.analisisDraft(productoId);
    if (draft.procedente === null || draft.procedente === undefined) return;
    const comentario = (draft.comentario || '').trim();
    if (!comentario) return;

    if (this.analisisSavingProductoId() !== null) return;
    this.analisisSavingProductoId.set(productoId);
    this.svc
      .guardarAnalisisProducto(p.id, productoId, {
        procedente: draft.procedente,
        comentario,
      })
      .subscribe({
        next: () => {
          this.snack.open('Análisis guardado', 'Cerrar', { duration: 2000 });
          // Mantener bloqueado hasta que se recargue la información.
          this.load(p.id, () => this.analisisSavingProductoId.set(null));
        },
        error: (e) => {
          this.analisisSavingProductoId.set(null);
          const msg = e?.error?.detail || 'No se pudo guardar el análisis';
          this.snack.open(String(msg), 'Cerrar', { duration: 3500 });
        },
      });
  }

  protected resetSatisfaccionForm(p: PQRSDetail): void {
    const s = p.satisfaccion_cliente;
    this.satisfaccionForm.reset({
      expectativa_cumplida: s ? s.expectativa_cumplida : null,
      comentarios: s?.comentarios ?? '',
    });
    this.satisfaccionSubmitted.set(false);
  }

  protected guardarSatisfaccion(): void {
    this.satisfaccionSubmitted.set(true);
    if (this.satisfaccionForm.invalid) {
      this.satisfaccionForm.markAllAsTouched();
      return;
    }
    const p = this.pqrs();
    if (!p || !this.puedeGestionarSatisfaccion(p)) return;

    const raw = this.satisfaccionForm.getRawValue();
    if (raw.expectativa_cumplida == null) return;

    if (this.satisfaccionSaving()) return;
    this.satisfaccionSaving.set(true);
    this.svc.guardarSatisfaccionCliente(p.id, {
      expectativa_cumplida: raw.expectativa_cumplida,
      comentarios: (raw.comentarios || '').trim() || null,
    }).subscribe({
      next: () => {
        this.snack.open('Satisfacción guardada', 'Cerrar', { duration: 2000 });
        this.load(p.id, () => this.satisfaccionSaving.set(false));
      },
      error: (e) => {
        this.satisfaccionSaving.set(false);
        const msg = e?.error?.detail || 'No se pudo guardar la satisfacción';
        this.snack.open(String(msg), 'Cerrar', { duration: 3500 });
      },
    });
  }

  private loadCatalogos(): void {
    this.usuarios.vendedores().subscribe({
      next: (list) => this.vendedores.set(list),
      error: () => this.vendedores.set([]),
    });
    this.svc.inconformidades().subscribe({
      next: (list) => this.inconformidades.set(list),
      error: () => this.inconformidades.set([]),
    });
    this.catalogo.categorias(true).subscribe({
      next: (list) => this.categorias.set(list),
      error: () => this.categorias.set([]),
    });
  }

  protected resetEditForm(p: PQRSDetail): void {
    const incId = p.inconformidad?.id ?? null;
    const vendId = p.vendedor?.id ?? null;
    this.editForm.reset({
      estado: p.estado,
      descripcion: p.descripcion ?? '',
      numero_factura: p.numero_factura ?? '',
      lote: p.lote ?? '',
      inconformidad_id: incId,
      vendedor_id: vendId,
    });
  }

  protected guardarCambios(): void {
    if (!this.puedeEditarPQRS()) return;
    const p = this.pqrs();
    if (!p || this.pqrsEsTerminal(p)) return;

    const raw = this.editForm.getRawValue();
    const payload: any = {
      estado: raw.estado || null,
      descripcion: raw.descripcion || null,
      numero_factura: raw.numero_factura || null,
      lote: raw.lote || null,
      inconformidad_id: raw.inconformidad_id,
      vendedor_id: raw.vendedor_id,
    };

    this.svc.update(p.id, payload).subscribe({
      next: () => {
        this.snack.open('PQRS actualizada', 'Cerrar', { duration: 2000 });
        this.load(p.id);
      },
      error: (e) => {
        const msg = e?.error?.detail || 'No se pudo actualizar la PQRS';
        this.snack.open(String(msg), 'Cerrar', { duration: 3500 });
      },
    });
  }

  addSeguimiento(): void {
    if (!this.puedeGestionarSeguimiento()) return;
    const p = this.pqrs();
    if (!p || (this.pqrsEsTerminal(p) && !this.soloRecogida(p))) return;
    if (this.segSaving()) return;
    this.segSaving.set(true);
    this.svc.crearSeguimiento(p.id, this.segForm.getRawValue()).subscribe({
      next: () => {
        this.snack.open('Seguimiento agregado', 'Cerrar', { duration: 2000 });
        this.segForm.controls.descripcion.setValue('');
        // Mantener bloqueado hasta que se recargue el historial.
        this.load(p.id, () => this.segSaving.set(false));
      },
      error: (e) => {
        this.segSaving.set(false);
        const msg = e?.error?.detail || 'No se pudo agregar el seguimiento';
        this.snack.open(String(msg), 'Cerrar', { duration: 3500 });
      },
    });
  }

  async subirEvidenciaProducto(e: Event, productoId: number, tipo: TipoEvidencia): Promise<void> {
    if (!this.puedeSubirEvidencia()) return;
    const p = this.pqrs();
    if (p && this.pqrsEsTerminal(p)) return;
    const input = e.target as HTMLInputElement;
    if (!p || !input.files?.length) return;
    const original = input.files[0];
    input.value = '';

    const errorOriginal = validarFotoOriginal(original);
    if (errorOriginal) {
      this.snack.open(errorOriginal, 'Cerrar', { duration: 5000 });
      return;
    }
    this.snack.open('Optimizando foto…', undefined, { duration: 10000 });
    const file = await optimizarFoto(original);
    this.snack.dismiss();
    const error = validarFotoEvidencia(file);
    if (error) {
      this.snack.open(error, 'Cerrar', { duration: 5000 });
      return;
    }
    this.pqrsServiceSubir(p.id, file, productoId, tipo);
  }

  private pqrsServiceSubir(pqrsId: number, file: File, productoId: number, tipo: TipoEvidencia): void {
    this.svc.subirEvidencia(pqrsId, file, { productoPqrsId: productoId, tipo }).subscribe({
      next: () => {
        this.snack.open('Foto actualizada correctamente', 'Cerrar', { duration: 2000 });
        this.load(pqrsId);
      },
      error: (err) => {
        const msg = err?.error?.detail || 'No se pudo actualizar la foto';
        this.snack.open(String(msg), 'Cerrar', { duration: 3500 });
      },
    });
  }

  descargarPdf(): void {
    const p = this.pqrs();
    if (!p || !this.puedeDescargarPdf()) return;
    this.svc.descargarPdf(p.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `pqrs-${p.radicado}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: () => {
        this.snack.open('No se pudo generar el PDF', 'Cerrar', { duration: 3000 });
      },
    });
  }

  fullUrl(url: string): string {
    if (url.startsWith('http')) return url;
    return `${environment.filesBaseUrl}${url}`;
  }
}
