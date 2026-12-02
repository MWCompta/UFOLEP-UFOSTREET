"use client";

import { useState } from "react";
import { Field, Select } from "@/components/ui/Field";
import { STAFF_ROLE_DESCRIPTIONS, STAFF_ROLE_LABELS, STAFF_ROLES, type StaffRole } from "@/lib/tournaments/staff";

/** Choix du rôle staff, avec la description des droits mise à jour en direct. */
export function StaffRoleSelect({ defaultRole = "reception" }: { defaultRole?: StaffRole }) {
  const [role, setRole] = useState<StaffRole>(defaultRole);
  return (
    <div className="flex flex-col gap-1">
      <Field label="Rôle">
        <Select name="role" value={role} onChange={(e) => setRole(e.target.value as StaffRole)}>
          {STAFF_ROLES.map((r) => (
            <option key={r} value={r}>
              {STAFF_ROLE_LABELS[r]}
            </option>
          ))}
        </Select>
      </Field>
      <p className="text-xs text-muted" aria-live="polite">
        {STAFF_ROLE_DESCRIPTIONS[role]}
      </p>
    </div>
  );
}
