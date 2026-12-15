import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatIconModule } from '@angular/material/icon';
import { ClienteService } from '@app/core/services/cliente.service';
import { AuthService } from '@app/core/services/auth.service';
import { UsuarioService } from '@app/core/services/usuario.service';
import { Usuario } from '@app/core/models/api.models';
import { P } from '@app/core/permissions';

@Component({
  selector: 'app-cliente-form',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink, MatIconModule],
  template: `
    <div class="max-w-3xl mx-auto space-y-4">
      <div class="flex items-center gap-3">
        <a routerLink="/clientes" class="text-brand hover:underline flex items-center">
          <mat-icon>arrow_back</mat-icon> Volver
        </a>
      </div>
      <h2 class="text-xl sm:text-2xl font-bold text-gray-800">
        {{ id() ? 'Editar' : 'Nuevo' }} cliente
      </h2>

      <form [formGroup]="form" (ngSubmit)="save()" class="card grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label class="label">Nombre *</label>
          <input class="input" formControlName="nombre" />
          <p *ngIf="form.get('nombre')?.touched && form.get('nombre')?.invalid" class="text-xs text-danger mt-1">
            El nombre es obligatorio.
          </p>
        </div>
        <div>
          <label class="label">Apellidos</label>
          <input class="input" formControlName="apellidos" />
        </div>
        <div>
          <label class="label">NIT *</label>
          <input class="input" formControlName="nit" [attr.disabled]="id() ? true : null" />
          <p *ngIf="form.get('nit')?.touched && form.get('nit')?.invalid" class="text-xs text-danger mt-1">
            El NIT es obligatorio.
          </p>
        </div>
        <div>
          <label class="label">Ciudad *</label>
          <input class="input" formControlName="ciudad" />
          <p *ngIf="form.get('ciudad')?.touched && form.get('ciudad')?.invalid" class="text-xs text-danger mt-1">
            La ciudad es obligatoria.
          </p>
        </div>
        <div>
          <label class="label">Teléfono *</label>
          <input class="input" formControlName="telefono" />
          <p *ngIf="form.get('telefono')?.touched && form.get('telefono')?.invalid" class="text-xs text-danger mt-1">
            El teléfono es obligatorio.
          </p>
        </div>
        <div>
          <label class="label">Correo *</label>
          <input type="email" class="input" formControlName="correo" />
          <p *ngIf="form.get('correo')?.touched && form.get('correo')?.invalid" class="text-xs text-danger mt-1">
            Ingresa un correo válido.
          </p>
        </div>
        <div class="sm:col-span-2">
          <label class="label">Dirección *</label>
          <input class="input" formControlName="direccion" />
          <p *ngIf="form.get('direccion')?.touched && form.get('direccion')?.invalid" class="text-xs text-danger mt-1">
            La dirección es obligatoria.
          </p>
        </div>

        <div *ngIf="puedeAsignarVendedor()" class="sm:col-span-2">
          <label class="label">Vendedor asignado</label>
          <select class="input" formControlName="vendedor_asignado_id">
            <option [ngValue]="null">(Sin asignar)</option>
            <option *ngFor="let v of vendedores()" [ngValue]="v.id">{{ v.nombre }} · {{ v.email }}</option>
          </select>
        </div>

        <div *ngIf="puedeAsignarVendedor()" class="sm:col-span-2">
          <label class="label">Compartir con otros vendedores</label>
          <p class="text-xs text-gray-500 mb-2">
            Los vendedores marcados también podrán ver este cliente y crearle PQRS.
          </p>
          <input
            class="input mb-2"
            placeholder="Buscar vendedor…"
            [value]="filtroCompartir()"
            (input)="filtroCompartir.set($any($event.target).value)"
          />
          <div class="border rounded-lg max-h-56 overflow-y-auto divide-y">
            <label
              *ngFor="let v of vendedoresParaCompartir()"
              class="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-gray-50"
            >
              <input
                type="checkbox"
                class="input-checkbox-rounded"
                [checked]="compartidos().has(v.id)"
                (change)="toggleCompartido(v.id, $any($event.target).checked)"
              />
              <span>{{ v.nombre }} · {{ v.email }}</span>
            </label>
            <p *ngIf="!vendedoresParaCompartir().length" class="px-3 py-2 text-sm text-gray-500">
              No hay vendedores para mostrar.
            </p>
          </div>
          <p class="text-xs text-gray-500 mt-1">
            {{ compartidos().size }} vendedor(es) seleccionado(s) además del asignado.
          </p>
        </div>

        <div *ngIf="puedeActivarCliente() && id()" class="sm:col-span-2 flex items-center gap-2">
          <input type="checkbox" id="activo" formControlName="activo" class="input-checkbox-rounded" />
          <label for="activo" class="text-sm text-gray-700">Cliente activo (desmarcar para deshabilitar)</label>
        </div>

        <div class="sm:col-span-2 flex flex-wrap gap-2 justify-end mt-4">
          <a routerLink="/clientes" class="btn-secondary">Cancelar</a>
          <button type="submit" class="btn-primary" [disabled]="form.invalid || saving()">
            {{ id() ? 'Actualizar' : 'Crear' }}
          </button>
        </div>
      </form>
    </div>
  `,
})
export class ClienteFormComponent implements OnInit {
  private fb = inject(FormBuilder);
  private svc = inject(ClienteService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private snack = inject(MatSnackBar);
  protected auth = inject(AuthService);
  private usuarios = inject(UsuarioService);

  protected id = signal<number | null>(null);
  protected saving = signal(false);
  protected vendedores = signal<Usuario[]>([]);
  protected compartidos = signal<Set<number>>(new Set());
  protected filtroCompartir = signal('');
  private asignadoId = signal<number | null>(null);

  /** Vendedores que se pueden marcar (sin el asignado, que ya tiene acceso). */
  protected vendedoresParaCompartir = computed(() => {
    const f = this.filtroCompartir().trim().toLowerCase();
    return this.vendedores().filter(
      (v) =>
        v.id !== this.asignadoId() &&
        (!f || v.nombre.toLowerCase().includes(f) || v.email.toLowerCase().includes(f))
    );
  });

  protected toggleCompartido(id: number, marcado: boolean): void {
    this.compartidos.update((s) => {
      const n = new Set(s);
      if (marcado) n.add(id);
      else n.delete(id);
      return n;
    });
  }

  protected puedeAsignarVendedor = (): boolean =>
    this.auth.can(P.CLIENTES_ASIGNAR_VENDEDOR);
  protected puedeActivarCliente = (): boolean => this.auth.can(P.CLIENTES_ACTIVAR);

  protected form = this.fb.nonNullable.group({
    nombre: ['', [Validators.required, Validators.maxLength(120)]],
    apellidos: ['', [Validators.maxLength(120)]],
    nit: ['', [Validators.required, Validators.maxLength(40)]],
    direccion: ['', [Validators.required, Validators.maxLength(200)]],
    telefono: ['', [Validators.required, Validators.maxLength(40)]],
    correo: ['', [Validators.required, Validators.email, Validators.maxLength(180)]],
    ciudad: ['', [Validators.required, Validators.maxLength(100)]],
    vendedor_asignado_id: [null as number | null],
    activo: [true],
  });

  ngOnInit(): void {
    this.form.get('vendedor_asignado_id')?.valueChanges.subscribe((id) => {
      this.asignadoId.set(id ?? null);
      if (id != null) this.toggleCompartido(id, false);
    });
    if (this.puedeAsignarVendedor()) {
      this.usuarios.vendedores().subscribe({
        next: (list) => this.vendedores.set(list),
        error: () => this.vendedores.set([]),
      });
    } else {
      this.form.get('vendedor_asignado_id')?.disable();
      this.form.get('activo')?.disable();
    }

    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      this.id.set(Number(id));
      this.svc.get(Number(id)).subscribe((c) => {
        this.form.patchValue({
          nombre: c.nombre,
          apellidos: c.apellidos || '',
          nit: c.nit,
          direccion: c.direccion || '',
          telefono: c.telefono || '',
          correo: c.correo || '',
          ciudad: c.ciudad || '',
          vendedor_asignado_id: c.vendedor_asignado_id ?? null,
          activo: c.activo !== false,
        });
        this.compartidos.set(new Set(c.vendedores_compartidos_ids ?? []));
      });
    }
  }

  save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    const raw: Record<string, unknown> = { ...this.form.getRawValue() };
    Object.keys(raw).forEach((k) => {
      if (typeof raw[k] === 'string') raw[k] = (raw[k] as string).trim();
      if (raw[k] === '') raw[k] = null;
    });

    if (!this.puedeAsignarVendedor()) {
      delete raw['vendedor_asignado_id'];
    } else if (!this.id() && raw['vendedor_asignado_id'] == null) {
      delete raw['vendedor_asignado_id'];
    }
    if (this.puedeAsignarVendedor()) {
      raw['vendedores_compartidos_ids'] = [...this.compartidos()];
    }
    if (!this.puedeActivarCliente() || !this.id()) {
      delete raw['activo'];
    }

    const req = this.id()
      ? this.svc.update(this.id()!, raw)
      : this.svc.create(raw);

    req.subscribe({
      next: () => {
        this.snack.open('Cliente guardado', 'Cerrar', { duration: 2000 });
        this.router.navigate(['/clientes']);
      },
      error: () => this.saving.set(false),
    });
  }
}
