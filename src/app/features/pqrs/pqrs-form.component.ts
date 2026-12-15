import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import {
  FormArray,
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatDialog } from '@angular/material/dialog';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { abrirAviso } from '@app/shared/components/aviso-dialog.component';
import {
  CategoriaProducto,
  Cliente,
  Inconformidad,
  ProductoCatalogo,
  TIPOS_EVIDENCIA_LABELS,
  TipoEvidencia,
  TipoPQRS,
  Usuario,
} from '@app/core/models/api.models';
import { AuthService } from '@app/core/services/auth.service';
import { P } from '@app/core/permissions';
import { CatalogoProductosService } from '@app/core/services/catalogo-productos.service';
import { ClienteService } from '@app/core/services/cliente.service';
import { PqrsService } from '@app/core/services/pqrs.service';
import {
  IMAGE_ACCEPT,
  MAX_REQUEST_BYTES,
  MAX_REQUEST_MB,
  MAX_UPLOAD_MB,
  validarFotoEvidencia,
  validarFotoOriginal,
} from '@app/core/utils/upload-validation';
import { optimizarFoto } from '@app/core/utils/optimizar-foto';
import { UsuarioService } from '@app/core/services/usuario.service';

/** Tipos donde producto y motivo son opcionales. */
const TIPOS_PRODUCTO_MOTIVO_OPCIONALES: ReadonlySet<TipoPQRS> = new Set([
  'QUEJA',
  'SUGERENCIA',
  'OTRO',
]);

/**
 * Regla de NO ROTACIÓN por fecha de lote: si los días transcurridos desde la
 * fecha del lote alcanzan el límite, el motivo de la PQRS pasa a "NO ROTACION".
 * Productos de la lista PRODUCTOS_NO_ROTACION_45: 45 días; demás productos: 60 días.
 */
const MOTIVO_NO_ROTACION = 'NO ROTACION';
/** Nombres exactos del catálogo (se comparan sin tildes, mayúsculas ni espacios). */
const PRODUCTOS_NO_ROTACION_45 = [
  'HARINA DE TRIGO LA NIEVE 20KG',
  'HARINA DE TRIGO LA NIEVE LEUDANTE 25LB',
  'HARINA DE TRIGO LA NIEVE LEUDANTE 10KG',
  'HARINA DE TRIGO LA NIEVE LEUDANTE 20KG',
  'LA NIEVE PAPEL PANADERIA 12.5KG',
  'LA NIEVE PAPEL PANADERIA 25KG',
  'LA NIEVE PAPEL PANADERIA 50KG',
  'LA NIEVE PAPEL REPOSTERIA 25KG',
  'LA NIEVE PAPEL REPOSTERIA 50KG',
  'LA NIEVE POLI PANADERIA 25KG',
  'LA NIEVE POLI PANADERIA 50KG',
  'LA NIEVE REPOSTERIA PREMIUM X 25KG',
  'LA NIEVE REPOSTERIA PREMIUM X 50 KG',
];
const DIAS_NO_ROTACION_45 = 45;
const DIAS_NO_ROTACION_DEFAULT = 60;

function mb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Mensaje legible del backend (detail string o lista de errores de validación). */
function detalleError(e: HttpErrorResponse): string {
  const detail = e?.error?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((d: any) => d?.msg)
      .filter(Boolean)
      .join('. ');
  }
  return '';
}

/** Mayúsculas y sin tildes, para comparar nombres. */
function normalizar(texto: string | null | undefined): string {
  return (texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Fecha local en formato YYYY-MM-DD (para el input type="date"). */
function hoyIso(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Días completos entre la fecha del lote (YYYY-MM-DD) y hoy; null si es inválida. */
function diasDesdeLote(lote: string | null | undefined): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((lote ?? '').trim());
  if (!m) return null;
  const fechaLote = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const h = new Date();
  const hoy = Date.UTC(h.getFullYear(), h.getMonth(), h.getDate());
  return Math.floor((hoy - fechaLote) / 86_400_000);
}

/** Clave de comparación: sin tildes, en mayúsculas y sin espacios ("50 KG" = "50KG"). */
function claveProducto(nombre: string | null | undefined): string {
  return normalizar(nombre).replace(/\s/g, '');
}

const CLAVES_NO_ROTACION_45: ReadonlySet<string> = new Set(
  PRODUCTOS_NO_ROTACION_45.map(claveProducto)
);

function diasLimiteNoRotacion(nombreProducto: string): number {
  return CLAVES_NO_ROTACION_45.has(claveProducto(nombreProducto))
    ? DIAS_NO_ROTACION_45
    : DIAS_NO_ROTACION_DEFAULT;
}

@Component({
  selector: 'app-pqrs-form',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink, MatIconModule],
  template: `
    <div class="max-w-4xl mx-auto space-y-4">
      <a routerLink="/pqrs" class="text-brand hover:underline inline-flex items-center">
        <mat-icon>arrow_back</mat-icon> Volver
      </a>
      <h2 class="text-xl sm:text-2xl font-bold text-gray-800">Nueva PQRS</h2>

      <form [formGroup]="form" (ngSubmit)="save()" class="card space-y-5">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <!-- Cliente buscador -->
          <div class="sm:col-span-2">
            <label class="label">Cliente *</label>
            <div class="relative">
              <input
                class="input"
                [value]="clienteLabel()"
                (input)="onClienteSearch($any($event.target).value)"
                placeholder="Buscar por nombre o NIT..." />
              <ul *ngIf="sugerencias().length"
                  class="absolute z-10 mt-1 w-full bg-white border rounded-lg shadow-lg max-h-60 overflow-auto">
                <li *ngFor="let c of sugerencias()"
                    (click)="seleccionarCliente(c)"
                    class="px-3 py-2 hover:bg-brand-light cursor-pointer">
                  <div class="font-medium">{{ c.nombre }} {{ c.apellidos }}</div>
                  <div class="text-xs text-gray-500">NIT: {{ c.nit }} · {{ c.ciudad || '' }}</div>
                </li>
              </ul>
            </div>
            <p *ngIf="form.get('cliente_id')?.touched && form.get('cliente_id')?.invalid"
               class="text-xs text-danger mt-1">Selecciona un cliente.</p>
          </div>

          <div>
            <label class="label">Tipo PQRS *</label>
            <select class="input" formControlName="tipo">
              <option value="QUEJA">Queja</option>
              <option value="RECLAMO">Reclamo</option>
              <option value="SUGERENCIA">Sugerencia</option>
              <option value="PETICION">Petición</option>
              <option value="OTRO">Otro</option>
            </select>
          </div>

          <div>
            <label class="label">Motivo{{ motivoObligatorio() ? ' *' : '' }}</label>
            <select class="input" formControlName="inconformidad_id">
              <option [ngValue]="null">— Seleccione —</option>
              <option
                *ngFor="let i of inconformidadesOrdenadas()"
                [ngValue]="i.id"
                [attr.title]="i.descripcion || null">
                {{ i.nombre }}
              </option>
            </select>
            <p *ngIf="form.get('inconformidad_id')?.touched && form.get('inconformidad_id')?.invalid"
               class="text-xs text-danger mt-1">Selecciona un motivo.</p>
            <p *ngIf="!motivoObligatorio()" class="text-xs text-gray-500 mt-1">
              Opcional para Queja, Sugerencia y Otro.
            </p>
            <p
              *ngIf="inconformidadSeleccionada()?.descripcion as desc"
              class="text-xs text-gray-500 mt-1 leading-snug max-w-prose">
              {{ desc }}
            </p>
          </div>

          <!-- Selector de vendedor (solo Admin / Admin Comercial) -->
          <div *ngIf="puedeAsignarVendedor()" class="sm:col-span-2">
            <label class="label">Vendedor asignado</label>
            <select class="input" formControlName="vendedor_id">
              <option [ngValue]="null">(Sin asignar)</option>
              <option *ngFor="let v of vendedores()" [ngValue]="v.id">
                {{ v.nombre }} · {{ v.email }}
              </option>
            </select>
            <p *ngIf="!vendedores().length" class="text-xs text-gray-500 mt-1">
              No hay vendedores activos registrados.
            </p>
          </div>

          <div class="sm:col-span-2">
            <label class="label">Descripción</label>
            <textarea rows="4" class="input" formControlName="descripcion"
                      placeholder="Describe la solicitud..."></textarea>
          </div>
        </div>

        <!-- Productos: categoría → producto del catálogo -->
        <div>
          <div class="flex items-center justify-between mb-2">
            <label class="label mb-0">Productos{{ productosObligatorios() ? ' *' : '' }}</label>
            <button type="button" class="btn-secondary" (click)="addProducto()">
              <mat-icon>add</mat-icon> Agregar producto
            </button>
          </div>
          <p class="text-xs text-gray-500 mb-2">
            <ng-container *ngIf="productosObligatorios(); else productosOpcionalesHint">
              Elige el producto y registra allí su factura, lote y comentario.
            </ng-container>
            <ng-template #productosOpcionalesHint>
              Opcional para Queja, Sugerencia y Otro. Si agregas productos, factura, lote y fotos son obligatorios.
            </ng-template>
          </p>
          <div formArrayName="productos" class="space-y-3">
            <div *ngFor="let ctrl of productos.controls; let i = index"
                 [formGroupName]="i"
                 class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-3 items-end border border-border rounded-lg p-3">
              <div class="xl:col-span-3">
                <label class="label text-xs">Categoría</label>
                <select class="input text-sm" formControlName="categoria_id">
                  <option [ngValue]="null">— Seleccione —</option>
                  <option *ngFor="let c of categorias()" [ngValue]="c.id">{{ c.nombre }}</option>
                </select>
              </div>
              <div class="xl:col-span-5">
                <label class="label text-xs">Producto</label>
                <select class="input text-sm min-w-0" formControlName="producto_catalogo_id">
                  <option [ngValue]="null">— Seleccione —</option>
                  <option *ngFor="let pr of opcionesForRow(i)" [ngValue]="pr.id">{{ pr.nombre }}</option>
                </select>
              </div>
              <div class="xl:col-span-2">
                <label class="label text-xs">Cantidad</label>
                <input type="number" min="0.01" step="0.01" class="input text-sm w-full"
                       formControlName="cantidad" />
              </div>
              <div class="xl:col-span-3">
                <label class="label text-xs">Número de factura *</label>
                <input class="input text-sm" formControlName="numero_factura" />
              </div>
              <div class="xl:col-span-3">
                <label class="label text-xs">Número de lote *</label>
                <input type="date" class="input text-sm" formControlName="lote" [max]="hoy" />
              </div>
              <div class="xl:col-span-4">
                <label class="label text-xs">Comentario del producto</label>
                <input
                  class="input text-sm"
                  formControlName="comentario"
                  placeholder="Detalle asociado a este producto" />
              </div>
              <div class="xl:col-span-6">
                <label class="label text-xs">{{ TIPOS_EVIDENCIA_LABELS.NO_CONFORMIDAD }} *</label>
                <input
                  type="file"
                  [accept]="IMAGE_ACCEPT"
                  class="input-file-pqrs text-sm"
                  (change)="onProductPhoto(i, 'NO_CONFORMIDAD', $event)" />
                <p *ngIf="optimizandoFoto(i, 'NO_CONFORMIDAD')" class="text-xs text-gray-500 mt-1">
                  Optimizando foto…
                </p>
                <p *ngIf="!optimizandoFoto(i, 'NO_CONFORMIDAD') && fotoProducto(i, 'NO_CONFORMIDAD') as f"
                   class="text-xs text-gray-500 mt-1 truncate">
                  {{ f.name }} · {{ pesoFoto(f) }}
                </p>
              </div>
              <div class="xl:col-span-6">
                <label class="label text-xs">{{ TIPOS_EVIDENCIA_LABELS.FOTO_LOTE }} *</label>
                <input
                  type="file"
                  [accept]="IMAGE_ACCEPT"
                  class="input-file-pqrs text-sm"
                  (change)="onProductPhoto(i, 'FOTO_LOTE', $event)" />
                <p *ngIf="optimizandoFoto(i, 'FOTO_LOTE')" class="text-xs text-gray-500 mt-1">
                  Optimizando foto…
                </p>
                <p *ngIf="!optimizandoFoto(i, 'FOTO_LOTE') && fotoProducto(i, 'FOTO_LOTE') as f"
                   class="text-xs text-gray-500 mt-1 truncate">
                  {{ f.name }} · {{ pesoFoto(f) }}
                </p>
              </div>
              <div class="xl:col-span-12 flex justify-end">
                <button type="button" class="btn-text-danger"
                        aria-label="Eliminar producto"
                        (click)="removeProducto(i)">
                  <mat-icon>delete</mat-icon>
                </button>
              </div>
            </div>
            <p *ngIf="!productos.length" class="text-xs text-gray-400">
              Sin productos agregados.
            </p>
            <p *ngIf="submitted() && !productosFotosCompletas()" class="text-xs text-danger mt-2">
              Cada producto debe tener las 2 fotos obligatorias: por no conformidad y foto del lote.
            </p>
            <p class="text-xs text-gray-400 mt-1">
              Fotos en JPG, JPEG, PNG, GIF o WEBP de máximo {{ MAX_UPLOAD_MB }} MB cada una.
            </p>
          </div>
        </div>

        <div class="flex flex-wrap justify-end gap-2">
          <a routerLink="/pqrs" class="btn-secondary">Cancelar</a>
          <button type="submit" class="btn-primary" [disabled]="form.invalid || saving() || optimizando().size > 0">
            Crear PQRS
          </button>
        </div>
      </form>
    </div>
  `,
})
export class PqrsFormComponent implements OnInit {
  protected readonly TIPOS_EVIDENCIA_LABELS = TIPOS_EVIDENCIA_LABELS;
  protected readonly hoy = hoyIso();

  private fb = inject(FormBuilder);
  private pqrs = inject(PqrsService);
  private catalogo = inject(CatalogoProductosService);
  private clientes = inject(ClienteService);
  private usuarios = inject(UsuarioService);
  private auth = inject(AuthService);
  private router = inject(Router);
  private snack = inject(MatSnackBar);
  private dialog = inject(MatDialog);
  /** Fotos que se están optimizando (clave `${rowId}:${tipo}`). */
  protected optimizando = signal<Set<string>>(new Set());

  protected inconformidades = signal<Inconformidad[]>([]);
  /** Lista plana: solo nombre en el desplegable; descripción vía tooltip (title) y texto bajo el select. */
  protected inconformidadesOrdenadas = computed(() =>
    [...this.inconformidades()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  );
  private readonly inconformidadIdSeleccionada = signal<number | null>(null);
  protected inconformidadSeleccionada = computed(() => {
    const id = this.inconformidadIdSeleccionada();
    if (id == null) return null;
    return this.inconformidades().find((x) => x.id === id) ?? null;
  });
  protected vendedores = signal<Usuario[]>([]);
  protected sugerencias = signal<Cliente[]>([]);
  protected clienteLabel = signal('');
  protected fotosPorProducto = signal<Record<string, Partial<Record<TipoEvidencia, File>>>>({});
  protected saving = signal(false);
  protected readonly IMAGE_ACCEPT = IMAGE_ACCEPT;
  protected readonly MAX_UPLOAD_MB = MAX_UPLOAD_MB;
  protected submitted = signal(false);
  protected categorias = signal<CategoriaProducto[]>([]);
  /** Opciones de producto por fila (clave = rowId del FormGroup). */
  protected opcionesByRowId = signal<Record<string, ProductoCatalogo[]>>({});
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  protected puedeAsignarVendedor = (): boolean => this.auth.can(P.PQRS_FILTRAR_VENDEDOR);

  protected form = this.fb.nonNullable.group({
    cliente_id: [null as number | null, Validators.required],
    tipo: ['QUEJA' as TipoPQRS, Validators.required],
    inconformidad_id: [null as number | null],
    vendedor_id: [null as number | null],
    descripcion: [''],
    productos: this.fb.array<FormGroup>([]),
  });

  get productos(): FormArray<FormGroup> {
    return this.form.get('productos') as FormArray<FormGroup>;
  }

  protected motivoObligatorio = (): boolean =>
    !TIPOS_PRODUCTO_MOTIVO_OPCIONALES.has(this.form.get('tipo')?.value as TipoPQRS);

  protected productosObligatorios = (): boolean => this.motivoObligatorio();

  ngOnInit(): void {
    this.pqrs.inconformidades().subscribe((list) => this.inconformidades.set(list));
    this.catalogo.categorias(true).subscribe({
      next: (c) => this.categorias.set(c),
      error: () => this.categorias.set([]),
    });
    const incCtrl = this.form.get('inconformidad_id');
    this.inconformidadIdSeleccionada.set(incCtrl?.value ?? null);
    incCtrl?.valueChanges.subscribe((v) => this.inconformidadIdSeleccionada.set(v));
    this.form.get('tipo')?.valueChanges.subscribe(() => this.aplicarReglasPorTipo());
    this.aplicarReglasPorTipo();
    if (this.puedeAsignarVendedor()) {
      this.usuarios.vendedores().subscribe({
        next: (list) => this.vendedores.set(list),
        error: () => this.vendedores.set([]),
      });
    }
  }

  private aplicarReglasPorTipo(): void {
    const ctrl = this.form.get('inconformidad_id');
    if (!ctrl) return;
    if (this.motivoObligatorio()) {
      ctrl.setValidators([Validators.required]);
      if (!this.productos.length) this.addProducto();
    } else {
      ctrl.clearValidators();
    }
    ctrl.updateValueAndValidity({ emitEvent: false });
  }

  opcionesForRow(i: number) {
    const rid = this.productos.at(i).get('rowId')?.value as string | undefined;
    if (!rid) return [];
    return this.opcionesByRowId()[rid] || [];
  }

  private setOpcionesRow(rowId: string, list: ProductoCatalogo[]): void {
    this.opcionesByRowId.update((m) => ({ ...m, [rowId]: list }));
  }

  private clearOpcionesRow(rowId: string): void {
    this.opcionesByRowId.update((m) => {
      const n = { ...m };
      delete n[rowId];
      return n;
    });
  }

  addProducto(): void {
    const rowId = crypto.randomUUID();
    const grp = this.fb.nonNullable.group({
      rowId: [rowId],
      categoria_id: [null as number | null, Validators.required],
      producto_catalogo_id: [null as number | null, Validators.required],
      nombre_producto: ['', Validators.required],
      cantidad: [1, [Validators.required, Validators.min(0.01)]],
      numero_factura: ['', Validators.required],
      lote: ['', Validators.required],
      comentario: [''],
    });
    grp.get('categoria_id')?.valueChanges.subscribe((cid) => {
      const rid = grp.get('rowId')?.value as string;
      grp.patchValue({ producto_catalogo_id: null, nombre_producto: '' }, { emitEvent: false });
      if (!cid) {
        this.clearOpcionesRow(rid);
        return;
      }
      this.catalogo.productosPorCategoria(cid, true).subscribe((list) => this.setOpcionesRow(rid, list));
    });
    grp.get('producto_catalogo_id')?.valueChanges.subscribe((pid) => {
      if (!pid) {
        grp.patchValue({ nombre_producto: '' }, { emitEvent: false });
        return;
      }
      const rid = grp.get('rowId')?.value as string;
      const list = this.opcionesByRowId()[rid] || [];
      const pr = list.find((x) => x.id === pid);
      if (pr) grp.patchValue({ nombre_producto: pr.nombre }, { emitEvent: false });
    });
    this.productos.push(grp);
  }

  removeProducto(i: number): void {
    const rid = this.productos.at(i).get('rowId')?.value as string | undefined;
    if (rid) {
      this.clearOpcionesRow(rid);
      this.fotosPorProducto.update((m) => {
        const n = { ...m };
        delete n[rid];
        return n;
      });
    }
    this.productos.removeAt(i);
  }

  async onProductPhoto(i: number, tipo: TipoEvidencia, e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const original = input.files?.[0];
    const rowId = this.productos.at(i).get('rowId')?.value as string;
    if (!rowId || !original) return;

    const quitarFoto = () =>
      this.fotosPorProducto.update((m) => {
        const actual = { ...(m[rowId] || {}) };
        delete actual[tipo];
        return { ...m, [rowId]: actual };
      });
    const rechazar = (error: string, file: File) => {
      input.value = '';
      quitarFoto();
      this.mostrarError(
        'Foto no válida',
        error,
        [`Tipo detectado: ${file.type || 'desconocido'} · Peso: ${mb(file.size)}`],
        `Formatos permitidos: JPG, JPEG, PNG, GIF o WEBP, de máximo ${MAX_UPLOAD_MB} MB cada una.`
      );
    };

    const errorOriginal = validarFotoOriginal(original);
    if (errorOriginal) return rechazar(errorOriginal, original);

    const clave = `${rowId}:${tipo}`;
    this.optimizando.update((s) => new Set(s).add(clave));
    let file: File;
    try {
      file = await optimizarFoto(original);
    } finally {
      this.optimizando.update((s) => {
        const n = new Set(s);
        n.delete(clave);
        return n;
      });
    }
    // El producto pudo eliminarse mientras se optimizaba la foto.
    if (!this.productos.controls.some((c) => c.get('rowId')?.value === rowId)) return;

    const error = validarFotoEvidencia(file);
    if (error) return rechazar(error, file);

    this.fotosPorProducto.update((m) => ({
      ...m,
      [rowId]: { ...(m[rowId] || {}), [tipo]: file },
    }));
  }

  optimizandoFoto(i: number, tipo: TipoEvidencia): boolean {
    const rowId = this.productos.at(i).get('rowId')?.value as string | undefined;
    return !!rowId && this.optimizando().has(`${rowId}:${tipo}`);
  }

  protected pesoFoto(f: File): string {
    return mb(f.size);
  }

  fotoProducto(i: number, tipo: TipoEvidencia): File | null {
    const rowId = this.productos.at(i).get('rowId')?.value as string | undefined;
    if (!rowId) return null;
    return this.fotosPorProducto()[rowId]?.[tipo] ?? null;
  }

  productosFotosCompletas(): boolean {
    if (!this.productos.length) return !this.productosObligatorios();
    const fotos = this.fotosPorProducto();
    return this.productos.controls.every((ctrl) => {
      const rowId = ctrl.get('rowId')?.value as string;
      const f = fotos[rowId];
      return !!f?.NO_CONFORMIDAD && !!f?.FOTO_LOTE;
    });
  }

  onClienteSearch(text: string): void {
    this.clienteLabel.set(text);
    this.form.patchValue({ cliente_id: null });
    clearTimeout(this.searchTimer);
    if (text.trim().length < 2) {
      this.sugerencias.set([]);
      return;
    }
    this.searchTimer = setTimeout(() => {
      this.clientes.list({ q: text, size: 8 }).subscribe((r) => this.sugerencias.set(r.items));
    }, 250);
  }

  seleccionarCliente(c: Cliente): void {
    this.form.patchValue({ cliente_id: c.id });
    this.clienteLabel.set(`${c.nombre} ${c.apellidos ?? ''} · NIT ${c.nit}`);
    this.sugerencias.set([]);
  }

  save(): void {
    this.submitted.set(true);
    const requiereProductos = this.productosObligatorios();
    if (
      this.form.invalid ||
      (requiereProductos && !this.productos.length) ||
      !this.productosFotosCompletas()
    ) {
      this.form.markAllAsTouched();
      if (requiereProductos && !this.productos.length) {
        this.snack.open('Debes registrar al menos un producto.', 'Cerrar', { duration: 3500 });
      } else if (this.productos.length && !this.productosFotosCompletas()) {
        this.snack.open(
          'Cada producto debe tener las 2 fotos obligatorias antes de guardar.',
          'Cerrar',
          { duration: 3500 }
        );
      }
      return;
    }
    const fotos = this.fotosParaEnviar();
    const invalidas = fotos
      .map((f) => validarFotoEvidencia(f.file))
      .filter((e): e is string => !!e);
    if (invalidas.length) {
      this.mostrarError(
        'Fotos no válidas',
        'Corrige estas fotos antes de crear la PQRS:',
        invalidas
      );
      return;
    }
    const totalBytes = fotos.reduce((acc, f) => acc + f.file.size, 0);
    if (totalBytes > MAX_REQUEST_BYTES) {
      this.mostrarError(
        'Las fotos pesan demasiado',
        `Las fotos suman ${mb(totalBytes)} y superan el máximo de ${MAX_REQUEST_MB} MB por PQRS. ` +
          'Reduce el tamaño de algunas fotos.',
        this.describirFotos(fotos)
      );
      return;
    }

    this.saving.set(true);
    this.aplicarMotivoNoRotacion().subscribe((ok) => {
      if (!ok) {
        this.saving.set(false);
        return;
      }
      this.verificarFotosLegibles(fotos).then((ilegibles) => {
        if (ilegibles.length) {
          this.saving.set(false);
          this.mostrarError(
            'No se pueden leer algunas fotos',
            'Estas fotos se movieron, se borraron o se modificaron después de elegirlas. ' +
              'Vuelve a seleccionarlas e intenta de nuevo:',
            ilegibles
          );
          return;
        }
        this.enviar(fotos);
      });
    });
  }

  private enviar(fotos: { productoIndex: number; tipo: TipoEvidencia; file: File }[]): void {
    const data = this.form.getRawValue();
    const payload: any = {
      ...data,
      productos: data.productos.map((p: any) => {
        const row: Record<string, unknown> = {
          nombre_producto: p.nombre_producto,
          cantidad: Number(p.cantidad),
          numero_factura: p.numero_factura?.trim() || null,
          lote: p.lote?.trim() || null,
          comentario: p.comentario?.trim() || null,
        };
        if (p.producto_catalogo_id != null) {
          row['producto_catalogo_id'] = p.producto_catalogo_id;
        }
        return row;
      }),
    };
    if (!payload.inconformidad_id) {
      payload.inconformidad_id = null;
    }
    if (!this.puedeAsignarVendedor() || !payload.vendedor_id) {
      delete payload.vendedor_id;
    }

    // Todo o nada: el backend solo crea la PQRS si todas las fotos se guardan.
    this.pqrs.createConEvidencias(payload, fotos).subscribe({
      next: (creada) => this.finalize(creada.id),
      error: (e: HttpErrorResponse) => {
        this.saving.set(false);
        this.mostrarErrorCreacion(e, fotos);
      },
    });
  }

  /** Modal con la causa concreta del fallo al crear la PQRS con sus fotos. */
  private mostrarErrorCreacion(
    e: HttpErrorResponse,
    fotos: { productoIndex: number; tipo: TipoEvidencia; file: File }[]
  ): void {
    const detalleBackend = detalleError(e);
    const listaFotos = this.describirFotos(fotos);
    const nota = 'La PQRS no fue creada. Tus datos siguen en el formulario.';

    if (e.status === 401) {
      abrirAviso(this.dialog, {
        tipo: 'warning',
        titulo: 'Tu sesión expiró',
        mensaje:
          'La PQRS no se guardó porque tu sesión venció mientras diligenciabas el formulario.\n\n' +
          'Para no perder lo que escribiste: abre la aplicación en otra pestaña, inicia sesión y ' +
          'vuelve a esta pestaña para pulsar "Crear PQRS" de nuevo.',
        aceptarTexto: 'Ir al inicio de sesión',
        cancelarTexto: 'Quedarme aquí',
      }).subscribe((irLogin) => {
        if (irLogin) {
          this.auth.logout();
          this.router.navigate(['/login']);
        }
      });
      return;
    }
    if (e.status === 403) {
      this.mostrarError('Sin permisos', detalleBackend || 'No tienes permiso para crear PQRS.', [], nota);
      return;
    }
    if (e.status === 413) {
      this.mostrarError(
        'Fotos demasiado pesadas',
        (detalleBackend || 'El servidor rechazó las fotos por su tamaño.') +
          ` Cada foto debe pesar máximo ${MAX_UPLOAD_MB} MB. Fotos enviadas:`,
        listaFotos,
        nota
      );
      return;
    }
    if (e.status === 415) {
      this.mostrarError(
        'Tipo de imagen no permitido',
        (detalleBackend || 'Alguna foto tiene un formato no permitido.') +
          ' Usa JPG, JPEG, PNG, GIF o WEBP. Fotos enviadas:',
        listaFotos,
        nota
      );
      return;
    }
    if (e.status === 0) {
      this.mostrarError(
        'No se pudo enviar la PQRS',
        'La conexión con el servidor se interrumpió antes de terminar de subir las fotos. ' +
          'Causas posibles: conexión a internet inestable o lenta, el envío tardó demasiado, ' +
          'o alguna foto se modificó o movió después de elegirla. Fotos enviadas:',
        listaFotos,
        nota + ' Revisa tu conexión e intenta de nuevo; si persiste, vuelve a seleccionar las fotos.'
      );
      return;
    }
    if (e.status >= 500) {
      this.mostrarError(
        'Error del servidor',
        (detalleBackend || 'El servidor no pudo guardar la PQRS ni sus fotos.') +
          ` (código ${e.status}). Fotos enviadas:`,
        listaFotos,
        nota + ' Si el problema persiste, comunícate con soporte con esta información.'
      );
      return;
    }
    this.mostrarError(
      'Revisa los datos',
      detalleBackend || `El servidor rechazó la solicitud (código ${e.status}).`,
      [],
      nota
    );
  }

  private mostrarError(titulo: string, mensaje: string, detalle: string[] = [], nota?: string): void {
    abrirAviso(this.dialog, { tipo: 'error', titulo, mensaje, detalle, nota }).subscribe();
  }

  private describirFotos(
    fotos: { productoIndex: number; tipo: TipoEvidencia; file: File }[]
  ): string[] {
    return fotos.map((f) => {
      const tipoArchivo = f.file.type || 'tipo desconocido';
      return (
        `Producto ${f.productoIndex + 1} · ${TIPOS_EVIDENCIA_LABELS[f.tipo]}: ` +
        `${f.file.name} — ${mb(f.file.size)} (${tipoArchivo})`
      );
    });
  }

  /** Detecta fotos que el navegador ya no puede leer (movidas, borradas o modificadas). */
  private async verificarFotosLegibles(
    fotos: { productoIndex: number; tipo: TipoEvidencia; file: File }[]
  ): Promise<string[]> {
    const ilegibles: string[] = [];
    for (const f of fotos) {
      try {
        await f.file.slice(0, 1).arrayBuffer();
      } catch {
        ilegibles.push(
          `Producto ${f.productoIndex + 1} · ${TIPOS_EVIDENCIA_LABELS[f.tipo]}: ${f.file.name}`
        );
      }
    }
    return ilegibles;
  }

  /** Fotos de cada producto, en el mismo orden de la lista de productos. */
  private fotosParaEnviar(): { productoIndex: number; tipo: TipoEvidencia; file: File }[] {
    const fotosMap = this.fotosPorProducto();
    const fotos: { productoIndex: number; tipo: TipoEvidencia; file: File }[] = [];
    this.productos.controls.forEach((ctrl, idx) => {
      const rowId = ctrl.get('rowId')?.value as string;
      const f = fotosMap[rowId];
      if (f?.NO_CONFORMIDAD) fotos.push({ productoIndex: idx, tipo: 'NO_CONFORMIDAD', file: f.NO_CONFORMIDAD });
      if (f?.FOTO_LOTE) fotos.push({ productoIndex: idx, tipo: 'FOTO_LOTE', file: f.FOTO_LOTE });
    });
    return fotos;
  }

  /**
   * Si algún producto supera el límite de días según su fecha de lote, cambia el
   * motivo a NO ROTACION y pide confirmación. Devuelve false si no se debe guardar.
   */
  private aplicarMotivoNoRotacion(): Observable<boolean> {
    const vencidos = this.productos.controls
      .map((ctrl) => {
        const nombre = (ctrl.get('nombre_producto')?.value as string) || 'Producto';
        const dias = diasDesdeLote(ctrl.get('lote')?.value as string);
        const limite = diasLimiteNoRotacion(nombre);
        return { nombre, dias, limite };
      })
      .filter((p) => p.dias != null && p.dias >= p.limite);
    if (!vencidos.length) return of(true);

    const noRotacion = this.inconformidades().find(
      (i) => normalizar(i.nombre) === MOTIVO_NO_ROTACION
    );
    if (!noRotacion) {
      this.mostrarError(
        'Falta el motivo "NO ROTACION"',
        'El lote supera los días permitidos, pero no existe el motivo "NO ROTACION". ' +
          'Créalo en Configuración > Motivos.'
      );
      return of(false);
    }

    const ctrl = this.form.get('inconformidad_id');
    if (ctrl?.value === noRotacion.id) return of(true);

    const motivoAnterior = this.inconformidadSeleccionada()?.nombre;
    return new Observable<boolean>((sub) => {
      abrirAviso(this.dialog, {
        tipo: 'warning',
        titulo: 'Cambio de motivo por fecha del lote',
        mensaje:
          `El motivo cambiará a "${noRotacion.nombre}"` +
          (motivoAnterior ? ` (antes: "${motivoAnterior}")` : '') +
          ' porque estos productos superan los días permitidos desde su lote:',
        detalle: vencidos.map((p) => `${p.nombre}: ${p.dias} días (límite ${p.limite})`),
        nota: 'Si la fecha del lote está mal, cancela y corrígela antes de guardar.',
        aceptarTexto: 'Guardar con este motivo',
        cancelarTexto: 'Cancelar',
      }).subscribe((ok) => {
        // Solo se cambia el motivo si el usuario acepta; al cancelar queda el que eligió.
        if (ok) ctrl?.setValue(noRotacion.id);
        sub.next(ok);
        sub.complete();
      });
    });
  }

  private finalize(id: number): void {
    this.pqrs.notificarCalidad(id).subscribe({
      next: (r) => this.finishCreate(id, r.notificado),
      error: (e) => {
        this.saving.set(false);
        const msg = e?.error?.detail || 'Faltan fotos obligatorias por producto.';
        this.snack.open(String(msg), 'Cerrar', { duration: 4000 });
        this.router.navigate(['/pqrs', id]);
      },
    });
  }

  private finishCreate(id: number, notificado = true): void {
    const msg = notificado
      ? 'PQRS creada correctamente'
      : 'PQRS creada como boceto. Se notificará al área cuando un administrador la abra.';
    this.snack.open(msg, 'Cerrar', { duration: notificado ? 2500 : 4500 });
    this.router.navigate(['/pqrs', id]);
  }
}
