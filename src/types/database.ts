// Generado por scripts/db/generate-types.mjs a partir de supabase/migrations. No editar a mano.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  __InternalSupabase: { PostgrestVersion: "12" };
  public: {
    Tables: {
      audit_logs: {
        Row: {
          id: number;
          organization_id: string | null;
          actor_id: string | null;
          action: string;
          entity_type: string;
          entity_id: string | null;
          summary: string | null;
          changes: Json | null;
          created_at: string;
        };
        Insert: {
          id?: never;
          organization_id?: string | null;
          actor_id?: string | null;
          action: string;
          entity_type: string;
          entity_id?: string | null;
          summary?: string | null;
          changes?: Json | null;
          created_at?: string;
        };
        Update: {
          id?: never;
          organization_id?: string | null;
          actor_id?: string | null;
          action?: string;
          entity_type?: string;
          entity_id?: string | null;
          summary?: string | null;
          changes?: Json | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "audit_logs_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
        ];
      };
      branches: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          code: string;
          address: string | null;
          city: string | null;
          province: string | null;
          phone: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          code: string;
          address?: string | null;
          city?: string | null;
          province?: string | null;
          phone?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          code?: string;
          address?: string | null;
          city?: string | null;
          province?: string | null;
          phone?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: "branches_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
        ];
      };
      brands: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: "brands_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
        ];
      };
      customer_contacts: {
        Row: {
          id: string;
          organization_id: string;
          customer_id: string;
          name: string;
          role: string | null;
          email: string | null;
          phone: string | null;
          is_primary: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          customer_id: string;
          name: string;
          role?: string | null;
          email?: string | null;
          phone?: string | null;
          is_primary?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          customer_id?: string;
          name?: string;
          role?: string | null;
          email?: string | null;
          phone?: string | null;
          is_primary?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "customer_contacts_organization_id_customer_id_fkey"; columns: ["organization_id", "customer_id"]; isOneToOne: false; referencedRelation: "customers"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      customer_interactions: {
        Row: {
          id: string;
          organization_id: string;
          customer_id: string;
          kind: Database["public"]["Enums"]["interaction_kind"];
          subject: string;
          body: string | null;
          due_at: string | null;
          completed_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          customer_id: string;
          kind?: Database["public"]["Enums"]["interaction_kind"];
          subject: string;
          body?: string | null;
          due_at?: string | null;
          completed_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          customer_id?: string;
          kind?: Database["public"]["Enums"]["interaction_kind"];
          subject?: string;
          body?: string | null;
          due_at?: string | null;
          completed_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "customer_interactions_organization_id_customer_id_fkey"; columns: ["organization_id", "customer_id"]; isOneToOne: false; referencedRelation: "customers"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      customers: {
        Row: {
          id: string;
          organization_id: string;
          kind: Database["public"]["Enums"]["party_kind"];
          name: string;
          legal_name: string | null;
          tax_id: string | null;
          email: string | null;
          phone: string | null;
          address: string | null;
          city: string | null;
          province: string | null;
          status: Database["public"]["Enums"]["customer_status"];
          segment: string | null;
          credit_limit: number | null;
          notes: string | null;
          assigned_to: string | null;
          anonymized_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          kind?: Database["public"]["Enums"]["party_kind"];
          name: string;
          legal_name?: string | null;
          tax_id?: string | null;
          email?: string | null;
          phone?: string | null;
          address?: string | null;
          city?: string | null;
          province?: string | null;
          status?: Database["public"]["Enums"]["customer_status"];
          segment?: string | null;
          credit_limit?: number | null;
          notes?: string | null;
          assigned_to?: string | null;
          anonymized_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          kind?: Database["public"]["Enums"]["party_kind"];
          name?: string;
          legal_name?: string | null;
          tax_id?: string | null;
          email?: string | null;
          phone?: string | null;
          address?: string | null;
          city?: string | null;
          province?: string | null;
          status?: Database["public"]["Enums"]["customer_status"];
          segment?: string | null;
          credit_limit?: number | null;
          notes?: string | null;
          assigned_to?: string | null;
          anonymized_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: "customers_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
        ];
      };
      data_subject_requests: {
        Row: {
          id: string;
          organization_id: string;
          number: string | null;
          subject_type: string;
          subject_name: string;
          subject_email: string | null;
          subject_reference_id: string | null;
          request_type: Database["public"]["Enums"]["dsr_type"];
          status: Database["public"]["Enums"]["dsr_status"];
          details: string | null;
          received_at: string;
          due_at: string;
          resolved_at: string | null;
          resolution_notes: string | null;
          handled_by: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          number?: string | null;
          subject_type: string;
          subject_name: string;
          subject_email?: string | null;
          subject_reference_id?: string | null;
          request_type: Database["public"]["Enums"]["dsr_type"];
          status?: Database["public"]["Enums"]["dsr_status"];
          details?: string | null;
          received_at?: string;
          due_at?: string;
          resolved_at?: string | null;
          resolution_notes?: string | null;
          handled_by?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          number?: string | null;
          subject_type?: string;
          subject_name?: string;
          subject_email?: string | null;
          subject_reference_id?: string | null;
          request_type?: Database["public"]["Enums"]["dsr_type"];
          status?: Database["public"]["Enums"]["dsr_status"];
          details?: string | null;
          received_at?: string;
          due_at?: string;
          resolved_at?: string | null;
          resolution_notes?: string | null;
          handled_by?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "data_subject_requests_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
        ];
      };
      document_sequences: {
        Row: {
          organization_id: string;
          doc_type: string;
          prefix: string;
          next_value: number;
        };
        Insert: {
          organization_id: string;
          doc_type: string;
          prefix: string;
          next_value?: number;
        };
        Update: {
          organization_id?: string;
          doc_type?: string;
          prefix?: string;
          next_value?: number;
        };
        Relationships: [
          { foreignKeyName: "document_sequences_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
        ];
      };
      finance_categories: {
        Row: {
          id: string;
          organization_id: string;
          kind: Database["public"]["Enums"]["finance_kind"];
          name: string;
          is_operating: boolean;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          kind: Database["public"]["Enums"]["finance_kind"];
          name: string;
          is_operating?: boolean;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          kind?: Database["public"]["Enums"]["finance_kind"];
          name?: string;
          is_operating?: boolean;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: "finance_categories_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
        ];
      };
      finance_transactions: {
        Row: {
          id: string;
          organization_id: string;
          branch_id: string | null;
          category_id: string;
          kind: Database["public"]["Enums"]["finance_kind"];
          amount: number;
          currency: string;
          occurred_on: string;
          description: string;
          payment_method: string | null;
          reference_type: string | null;
          reference_id: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          branch_id?: string | null;
          category_id: string;
          kind: Database["public"]["Enums"]["finance_kind"];
          amount: number;
          currency?: string;
          occurred_on?: string;
          description: string;
          payment_method?: string | null;
          reference_type?: string | null;
          reference_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          branch_id?: string | null;
          category_id?: string;
          kind?: Database["public"]["Enums"]["finance_kind"];
          amount?: number;
          currency?: string;
          occurred_on?: string;
          description?: string;
          payment_method?: string | null;
          reference_type?: string | null;
          reference_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: "finance_transactions_organization_id_branch_id_fkey"; columns: ["organization_id", "branch_id"]; isOneToOne: false; referencedRelation: "branches"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "finance_transactions_organization_id_category_id_fkey"; columns: ["organization_id", "category_id"]; isOneToOne: false; referencedRelation: "finance_categories"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "finance_transactions_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
        ];
      };
      inventory_balances: {
        Row: {
          id: string;
          organization_id: string;
          variant_id: string;
          warehouse_id: string;
          on_hand: number;
          reserved: number;
          committed: number;
          in_transit: number;
          available: number | null;
          avg_cost: number;
          default_location_id: string | null;
          last_movement_at: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          variant_id: string;
          warehouse_id: string;
          on_hand?: number;
          reserved?: number;
          committed?: number;
          in_transit?: number;
          available?: never;
          avg_cost?: number;
          default_location_id?: string | null;
          last_movement_at?: string | null;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          variant_id?: string;
          warehouse_id?: string;
          on_hand?: number;
          reserved?: number;
          committed?: number;
          in_transit?: number;
          available?: never;
          avg_cost?: number;
          default_location_id?: string | null;
          last_movement_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "inventory_balances_organization_id_variant_id_fkey"; columns: ["organization_id", "variant_id"]; isOneToOne: false; referencedRelation: "product_variants"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "inventory_balances_organization_id_warehouse_id_fkey"; columns: ["organization_id", "warehouse_id"]; isOneToOne: false; referencedRelation: "warehouses"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "inventory_balances_warehouse_id_default_location_id_fkey"; columns: ["warehouse_id", "default_location_id"]; isOneToOne: false; referencedRelation: "warehouse_locations"; referencedColumns: ["warehouse_id", "id"] },
        ];
      };
      inventory_movements: {
        Row: {
          id: string;
          organization_id: string;
          variant_id: string;
          warehouse_id: string;
          location_id: string | null;
          movement_type: Database["public"]["Enums"]["movement_type"];
          quantity: number;
          unit_cost: number;
          balance_after: number;
          lot_code: string | null;
          expires_at: string | null;
          reason: string | null;
          reference_type: string | null;
          reference_id: string | null;
          idempotency_key: string;
          occurred_at: string;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          variant_id: string;
          warehouse_id: string;
          location_id?: string | null;
          movement_type: Database["public"]["Enums"]["movement_type"];
          quantity: number;
          unit_cost?: number;
          balance_after: number;
          lot_code?: string | null;
          expires_at?: string | null;
          reason?: string | null;
          reference_type?: string | null;
          reference_id?: string | null;
          idempotency_key: string;
          occurred_at?: string;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          variant_id?: string;
          warehouse_id?: string;
          location_id?: string | null;
          movement_type?: Database["public"]["Enums"]["movement_type"];
          quantity?: number;
          unit_cost?: number;
          balance_after?: number;
          lot_code?: string | null;
          expires_at?: string | null;
          reason?: string | null;
          reference_type?: string | null;
          reference_id?: string | null;
          idempotency_key?: string;
          occurred_at?: string;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "inventory_movements_organization_id_variant_id_fkey"; columns: ["organization_id", "variant_id"]; isOneToOne: false; referencedRelation: "product_variants"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "inventory_movements_organization_id_warehouse_id_fkey"; columns: ["organization_id", "warehouse_id"]; isOneToOne: false; referencedRelation: "warehouses"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "inventory_movements_warehouse_id_location_id_fkey"; columns: ["warehouse_id", "location_id"]; isOneToOne: false; referencedRelation: "warehouse_locations"; referencedColumns: ["warehouse_id", "id"] },
        ];
      };
      invitations: {
        Row: {
          id: string;
          organization_id: string;
          email: string;
          role_id: string;
          all_branches: boolean;
          branch_ids: string[];
          token_hash: string;
          expires_at: string;
          accepted_at: string | null;
          accepted_by: string | null;
          revoked_at: string | null;
          invited_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          email: string;
          role_id: string;
          all_branches?: boolean;
          branch_ids?: string[];
          token_hash: string;
          expires_at?: string;
          accepted_at?: string | null;
          accepted_by?: string | null;
          revoked_at?: string | null;
          invited_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          email?: string;
          role_id?: string;
          all_branches?: boolean;
          branch_ids?: string[];
          token_hash?: string;
          expires_at?: string;
          accepted_at?: string | null;
          accepted_by?: string | null;
          revoked_at?: string | null;
          invited_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "invitations_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
          { foreignKeyName: "invitations_organization_id_role_id_fkey"; columns: ["organization_id", "role_id"]; isOneToOne: false; referencedRelation: "roles"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      member_branches: {
        Row: {
          organization_id: string;
          member_id: string;
          branch_id: string;
        };
        Insert: {
          organization_id: string;
          member_id: string;
          branch_id: string;
        };
        Update: {
          organization_id?: string;
          member_id?: string;
          branch_id?: string;
        };
        Relationships: [
          { foreignKeyName: "member_branches_organization_id_branch_id_fkey"; columns: ["organization_id", "branch_id"]; isOneToOne: false; referencedRelation: "branches"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "member_branches_organization_id_member_id_fkey"; columns: ["organization_id", "member_id"]; isOneToOne: false; referencedRelation: "organization_members"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      notification_reads: {
        Row: {
          notification_id: string;
          user_id: string;
          read_at: string;
        };
        Insert: {
          notification_id: string;
          user_id?: string;
          read_at?: string;
        };
        Update: {
          notification_id?: string;
          user_id?: string;
          read_at?: string;
        };
        Relationships: [
          { foreignKeyName: "notification_reads_notification_id_fkey"; columns: ["notification_id"]; isOneToOne: false; referencedRelation: "notifications"; referencedColumns: ["id"] },
        ];
      };
      notifications: {
        Row: {
          id: string;
          organization_id: string;
          recipient_id: string | null;
          audience_permission: string | null;
          kind: string;
          severity: Database["public"]["Enums"]["notification_severity"];
          title: string;
          body: string | null;
          link: string | null;
          entity_type: string | null;
          entity_id: string | null;
          dedupe_key: string | null;
          resolved_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          recipient_id?: string | null;
          audience_permission?: string | null;
          kind: string;
          severity?: Database["public"]["Enums"]["notification_severity"];
          title: string;
          body?: string | null;
          link?: string | null;
          entity_type?: string | null;
          entity_id?: string | null;
          dedupe_key?: string | null;
          resolved_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          recipient_id?: string | null;
          audience_permission?: string | null;
          kind?: string;
          severity?: Database["public"]["Enums"]["notification_severity"];
          title?: string;
          body?: string | null;
          link?: string | null;
          entity_type?: string | null;
          entity_id?: string | null;
          dedupe_key?: string | null;
          resolved_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "notifications_audience_permission_fkey"; columns: ["audience_permission"]; isOneToOne: false; referencedRelation: "permissions"; referencedColumns: ["key"] },
          { foreignKeyName: "notifications_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
        ];
      };
      organization_members: {
        Row: {
          id: string;
          organization_id: string;
          user_id: string;
          role_id: string;
          status: Database["public"]["Enums"]["member_status"];
          all_branches: boolean;
          job_title: string | null;
          invited_by: string | null;
          last_access_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          user_id: string;
          role_id: string;
          status?: Database["public"]["Enums"]["member_status"];
          all_branches?: boolean;
          job_title?: string | null;
          invited_by?: string | null;
          last_access_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          user_id?: string;
          role_id?: string;
          status?: Database["public"]["Enums"]["member_status"];
          all_branches?: boolean;
          job_title?: string | null;
          invited_by?: string | null;
          last_access_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "organization_members_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
          { foreignKeyName: "organization_members_organization_id_role_id_fkey"; columns: ["organization_id", "role_id"]; isOneToOne: false; referencedRelation: "roles"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      organization_settings: {
        Row: {
          organization_id: string;
          enabled_modules: string[];
          allow_negative_stock: boolean;
          default_tax_rate: number;
          low_stock_alerts: boolean;
          expiry_alert_days: number;
          suspicious_adjustment_value: number;
          session_timeout_minutes: number;
          data_controller_name: string | null;
          data_controller_contact: string | null;
          data_retention_months: number;
          updated_at: string;
        };
        Insert: {
          organization_id: string;
          enabled_modules?: string[];
          allow_negative_stock?: boolean;
          default_tax_rate?: number;
          low_stock_alerts?: boolean;
          expiry_alert_days?: number;
          suspicious_adjustment_value?: number;
          session_timeout_minutes?: number;
          data_controller_name?: string | null;
          data_controller_contact?: string | null;
          data_retention_months?: number;
          updated_at?: string;
        };
        Update: {
          organization_id?: string;
          enabled_modules?: string[];
          allow_negative_stock?: boolean;
          default_tax_rate?: number;
          low_stock_alerts?: boolean;
          expiry_alert_days?: number;
          suspicious_adjustment_value?: number;
          session_timeout_minutes?: number;
          data_controller_name?: string | null;
          data_controller_contact?: string | null;
          data_retention_months?: number;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "organization_settings_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: true; referencedRelation: "organizations"; referencedColumns: ["id"] },
        ];
      };
      organizations: {
        Row: {
          id: string;
          name: string;
          legal_name: string | null;
          tax_id: string | null;
          logo_path: string | null;
          currency: string;
          timezone: string;
          locale: string;
          country: string;
          is_demo: boolean;
          status: Database["public"]["Enums"]["organization_status"];
          created_by: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          name: string;
          legal_name?: string | null;
          tax_id?: string | null;
          logo_path?: string | null;
          currency?: string;
          timezone?: string;
          locale?: string;
          country?: string;
          is_demo?: boolean;
          status?: Database["public"]["Enums"]["organization_status"];
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          name?: string;
          legal_name?: string | null;
          tax_id?: string | null;
          logo_path?: string | null;
          currency?: string;
          timezone?: string;
          locale?: string;
          country?: string;
          is_demo?: boolean;
          status?: Database["public"]["Enums"]["organization_status"];
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
        ];
      };
      permissions: {
        Row: {
          key: string;
          module: string;
          description: string;
          sort_order: number;
        };
        Insert: {
          key: string;
          module: string;
          description: string;
          sort_order?: number;
        };
        Update: {
          key?: string;
          module?: string;
          description?: string;
          sort_order?: number;
        };
        Relationships: [
        ];
      };
      platform_admins: {
        Row: {
          user_id: string;
          created_at: string;
        };
        Insert: {
          user_id: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          created_at?: string;
        };
        Relationships: [
        ];
      };
      policy_acceptances: {
        Row: {
          id: string;
          user_id: string;
          document_key: string;
          document_version: string;
          accepted_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          document_key: string;
          document_version: string;
          accepted_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          document_key?: string;
          document_version?: string;
          accepted_at?: string;
        };
        Relationships: [
        ];
      };
      product_categories: {
        Row: {
          id: string;
          organization_id: string;
          parent_id: string | null;
          name: string;
          description: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          parent_id?: string | null;
          name: string;
          description?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          parent_id?: string | null;
          name?: string;
          description?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: "product_categories_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
          { foreignKeyName: "product_categories_organization_id_parent_id_fkey"; columns: ["organization_id", "parent_id"]; isOneToOne: false; referencedRelation: "product_categories"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      product_variants: {
        Row: {
          id: string;
          organization_id: string;
          product_id: string;
          sku: string;
          barcode: string | null;
          name: string;
          attributes: Json;
          cost_price: number | null;
          sale_price: number | null;
          is_default: boolean;
          is_active: boolean;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          product_id: string;
          sku: string;
          barcode?: string | null;
          name?: string;
          attributes?: Json;
          cost_price?: number | null;
          sale_price?: number | null;
          is_default?: boolean;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          product_id?: string;
          sku?: string;
          barcode?: string | null;
          name?: string;
          attributes?: Json;
          cost_price?: number | null;
          sale_price?: number | null;
          is_default?: boolean;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: "product_variants_organization_id_product_id_fkey"; columns: ["organization_id", "product_id"]; isOneToOne: false; referencedRelation: "products"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      products: {
        Row: {
          id: string;
          organization_id: string;
          sku: string;
          barcode: string | null;
          name: string;
          description: string | null;
          category_id: string | null;
          brand_id: string | null;
          unit_id: string | null;
          cost_price: number;
          sale_price: number;
          tax_rate: number;
          min_stock: number;
          max_stock: number | null;
          reorder_qty: number | null;
          track_expiry: boolean;
          status: Database["public"]["Enums"]["product_status"];
          image_path: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          sku: string;
          barcode?: string | null;
          name: string;
          description?: string | null;
          category_id?: string | null;
          brand_id?: string | null;
          unit_id?: string | null;
          cost_price?: number;
          sale_price?: number;
          tax_rate?: number;
          min_stock?: number;
          max_stock?: number | null;
          reorder_qty?: number | null;
          track_expiry?: boolean;
          status?: Database["public"]["Enums"]["product_status"];
          image_path?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          sku?: string;
          barcode?: string | null;
          name?: string;
          description?: string | null;
          category_id?: string | null;
          brand_id?: string | null;
          unit_id?: string | null;
          cost_price?: number;
          sale_price?: number;
          tax_rate?: number;
          min_stock?: number;
          max_stock?: number | null;
          reorder_qty?: number | null;
          track_expiry?: boolean;
          status?: Database["public"]["Enums"]["product_status"];
          image_path?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: "products_organization_id_brand_id_fkey"; columns: ["organization_id", "brand_id"]; isOneToOne: false; referencedRelation: "brands"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "products_organization_id_category_id_fkey"; columns: ["organization_id", "category_id"]; isOneToOne: false; referencedRelation: "product_categories"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "products_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
          { foreignKeyName: "products_organization_id_unit_id_fkey"; columns: ["organization_id", "unit_id"]; isOneToOne: false; referencedRelation: "units_of_measure"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      purchase_order_items: {
        Row: {
          id: string;
          organization_id: string;
          purchase_order_id: string;
          variant_id: string;
          description: string | null;
          quantity: number;
          quantity_received: number;
          unit_cost: number;
          tax_rate: number;
          line_total: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          purchase_order_id: string;
          variant_id: string;
          description?: string | null;
          quantity: number;
          quantity_received?: number;
          unit_cost?: number;
          tax_rate?: number;
          line_total?: never;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          purchase_order_id?: string;
          variant_id?: string;
          description?: string | null;
          quantity?: number;
          quantity_received?: number;
          unit_cost?: number;
          tax_rate?: number;
          line_total?: never;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "purchase_order_items_organization_id_purchase_order_id_fkey"; columns: ["organization_id", "purchase_order_id"]; isOneToOne: false; referencedRelation: "purchase_orders"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "purchase_order_items_organization_id_variant_id_fkey"; columns: ["organization_id", "variant_id"]; isOneToOne: false; referencedRelation: "product_variants"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      purchase_orders: {
        Row: {
          id: string;
          organization_id: string;
          number: string | null;
          supplier_id: string;
          warehouse_id: string;
          status: Database["public"]["Enums"]["purchase_order_status"];
          order_date: string;
          expected_date: string | null;
          currency: string;
          subtotal: number;
          tax_total: number;
          total: number;
          notes: string | null;
          created_by: string | null;
          approved_by: string | null;
          ordered_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          number?: string | null;
          supplier_id: string;
          warehouse_id: string;
          status?: Database["public"]["Enums"]["purchase_order_status"];
          order_date?: string;
          expected_date?: string | null;
          currency?: string;
          subtotal?: number;
          tax_total?: number;
          total?: number;
          notes?: string | null;
          created_by?: string | null;
          approved_by?: string | null;
          ordered_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          number?: string | null;
          supplier_id?: string;
          warehouse_id?: string;
          status?: Database["public"]["Enums"]["purchase_order_status"];
          order_date?: string;
          expected_date?: string | null;
          currency?: string;
          subtotal?: number;
          tax_total?: number;
          total?: number;
          notes?: string | null;
          created_by?: string | null;
          approved_by?: string | null;
          ordered_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "purchase_orders_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
          { foreignKeyName: "purchase_orders_organization_id_supplier_id_fkey"; columns: ["organization_id", "supplier_id"]; isOneToOne: false; referencedRelation: "suppliers"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "purchase_orders_organization_id_warehouse_id_fkey"; columns: ["organization_id", "warehouse_id"]; isOneToOne: false; referencedRelation: "warehouses"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      purchase_receipt_items: {
        Row: {
          id: string;
          organization_id: string;
          receipt_id: string;
          purchase_order_item_id: string;
          variant_id: string;
          quantity: number;
          unit_cost: number;
          lot_code: string | null;
          expires_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          receipt_id: string;
          purchase_order_item_id: string;
          variant_id: string;
          quantity: number;
          unit_cost: number;
          lot_code?: string | null;
          expires_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          receipt_id?: string;
          purchase_order_item_id?: string;
          variant_id?: string;
          quantity?: number;
          unit_cost?: number;
          lot_code?: string | null;
          expires_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: "purchase_receipt_items_organization_id_receipt_id_fkey"; columns: ["organization_id", "receipt_id"]; isOneToOne: false; referencedRelation: "purchase_receipts"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "purchase_receipt_items_organization_id_variant_id_fkey"; columns: ["organization_id", "variant_id"]; isOneToOne: false; referencedRelation: "product_variants"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "purchase_receipt_items_purchase_order_item_id_fkey"; columns: ["purchase_order_item_id"]; isOneToOne: false; referencedRelation: "purchase_order_items"; referencedColumns: ["id"] },
        ];
      };
      purchase_receipts: {
        Row: {
          id: string;
          organization_id: string;
          number: string | null;
          purchase_order_id: string;
          warehouse_id: string;
          supplier_document: string | null;
          notes: string | null;
          idempotency_key: string;
          received_by: string | null;
          received_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          number?: string | null;
          purchase_order_id: string;
          warehouse_id: string;
          supplier_document?: string | null;
          notes?: string | null;
          idempotency_key: string;
          received_by?: string | null;
          received_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          number?: string | null;
          purchase_order_id?: string;
          warehouse_id?: string;
          supplier_document?: string | null;
          notes?: string | null;
          idempotency_key?: string;
          received_by?: string | null;
          received_at?: string;
        };
        Relationships: [
          { foreignKeyName: "purchase_receipts_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
          { foreignKeyName: "purchase_receipts_organization_id_purchase_order_id_fkey"; columns: ["organization_id", "purchase_order_id"]; isOneToOne: false; referencedRelation: "purchase_orders"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "purchase_receipts_organization_id_warehouse_id_fkey"; columns: ["organization_id", "warehouse_id"]; isOneToOne: false; referencedRelation: "warehouses"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      role_permissions: {
        Row: {
          organization_id: string;
          role_id: string;
          permission_key: string;
        };
        Insert: {
          organization_id: string;
          role_id: string;
          permission_key: string;
        };
        Update: {
          organization_id?: string;
          role_id?: string;
          permission_key?: string;
        };
        Relationships: [
          { foreignKeyName: "role_permissions_organization_id_role_id_fkey"; columns: ["organization_id", "role_id"]; isOneToOne: false; referencedRelation: "roles"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "role_permissions_permission_key_fkey"; columns: ["permission_key"]; isOneToOne: false; referencedRelation: "permissions"; referencedColumns: ["key"] },
        ];
      };
      roles: {
        Row: {
          id: string;
          organization_id: string;
          key: string;
          name: string;
          description: string | null;
          is_system: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          key: string;
          name: string;
          description?: string | null;
          is_system?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          key?: string;
          name?: string;
          description?: string | null;
          is_system?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "roles_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
        ];
      };
      sales_order_items: {
        Row: {
          id: string;
          organization_id: string;
          sales_order_id: string;
          variant_id: string;
          description: string | null;
          quantity: number;
          quantity_shipped: number;
          quantity_returned: number;
          unit_price: number;
          discount_pct: number;
          tax_rate: number;
          unit_cost: number;
          line_total: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          sales_order_id: string;
          variant_id: string;
          description?: string | null;
          quantity: number;
          quantity_shipped?: number;
          quantity_returned?: number;
          unit_price: number;
          discount_pct?: number;
          tax_rate?: number;
          unit_cost?: number;
          line_total?: never;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          sales_order_id?: string;
          variant_id?: string;
          description?: string | null;
          quantity?: number;
          quantity_shipped?: number;
          quantity_returned?: number;
          unit_price?: number;
          discount_pct?: number;
          tax_rate?: number;
          unit_cost?: number;
          line_total?: never;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "sales_order_items_organization_id_sales_order_id_fkey"; columns: ["organization_id", "sales_order_id"]; isOneToOne: false; referencedRelation: "sales_orders"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "sales_order_items_organization_id_variant_id_fkey"; columns: ["organization_id", "variant_id"]; isOneToOne: false; referencedRelation: "product_variants"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      sales_orders: {
        Row: {
          id: string;
          organization_id: string;
          number: string | null;
          customer_id: string;
          warehouse_id: string;
          status: Database["public"]["Enums"]["sales_order_status"];
          order_date: string;
          valid_until: string | null;
          currency: string;
          subtotal: number;
          discount_total: number;
          tax_total: number;
          total: number;
          cost_total: number;
          notes: string | null;
          exchange_of: string | null;
          created_by: string | null;
          confirmed_at: string | null;
          shipped_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          number?: string | null;
          customer_id: string;
          warehouse_id: string;
          status?: Database["public"]["Enums"]["sales_order_status"];
          order_date?: string;
          valid_until?: string | null;
          currency?: string;
          subtotal?: number;
          discount_total?: number;
          tax_total?: number;
          total?: number;
          cost_total?: number;
          notes?: string | null;
          exchange_of?: string | null;
          created_by?: string | null;
          confirmed_at?: string | null;
          shipped_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          number?: string | null;
          customer_id?: string;
          warehouse_id?: string;
          status?: Database["public"]["Enums"]["sales_order_status"];
          order_date?: string;
          valid_until?: string | null;
          currency?: string;
          subtotal?: number;
          discount_total?: number;
          tax_total?: number;
          total?: number;
          cost_total?: number;
          notes?: string | null;
          exchange_of?: string | null;
          created_by?: string | null;
          confirmed_at?: string | null;
          shipped_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "sales_orders_organization_id_customer_id_fkey"; columns: ["organization_id", "customer_id"]; isOneToOne: false; referencedRelation: "customers"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "sales_orders_organization_id_exchange_of_fkey"; columns: ["organization_id", "exchange_of"]; isOneToOne: false; referencedRelation: "sales_orders"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "sales_orders_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
          { foreignKeyName: "sales_orders_organization_id_warehouse_id_fkey"; columns: ["organization_id", "warehouse_id"]; isOneToOne: false; referencedRelation: "warehouses"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      sales_return_items: {
        Row: {
          id: string;
          organization_id: string;
          return_id: string;
          sales_order_item_id: string;
          variant_id: string;
          quantity: number;
          restock: boolean;
        };
        Insert: {
          id?: string;
          organization_id: string;
          return_id: string;
          sales_order_item_id: string;
          variant_id: string;
          quantity: number;
          restock?: boolean;
        };
        Update: {
          id?: string;
          organization_id?: string;
          return_id?: string;
          sales_order_item_id?: string;
          variant_id?: string;
          quantity?: number;
          restock?: boolean;
        };
        Relationships: [
          { foreignKeyName: "sales_return_items_organization_id_return_id_fkey"; columns: ["organization_id", "return_id"]; isOneToOne: false; referencedRelation: "sales_returns"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "sales_return_items_organization_id_variant_id_fkey"; columns: ["organization_id", "variant_id"]; isOneToOne: false; referencedRelation: "product_variants"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "sales_return_items_sales_order_item_id_fkey"; columns: ["sales_order_item_id"]; isOneToOne: false; referencedRelation: "sales_order_items"; referencedColumns: ["id"] },
        ];
      };
      sales_returns: {
        Row: {
          id: string;
          organization_id: string;
          number: string | null;
          sales_order_id: string;
          warehouse_id: string;
          reason: string;
          is_exchange: boolean;
          exchange_order_id: string | null;
          idempotency_key: string;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          number?: string | null;
          sales_order_id: string;
          warehouse_id: string;
          reason: string;
          is_exchange?: boolean;
          exchange_order_id?: string | null;
          idempotency_key: string;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          number?: string | null;
          sales_order_id?: string;
          warehouse_id?: string;
          reason?: string;
          is_exchange?: boolean;
          exchange_order_id?: string | null;
          idempotency_key?: string;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "sales_returns_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
          { foreignKeyName: "sales_returns_organization_id_sales_order_id_fkey"; columns: ["organization_id", "sales_order_id"]; isOneToOne: false; referencedRelation: "sales_orders"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "sales_returns_organization_id_warehouse_id_fkey"; columns: ["organization_id", "warehouse_id"]; isOneToOne: false; referencedRelation: "warehouses"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      stock_count_items: {
        Row: {
          id: string;
          organization_id: string;
          count_id: string;
          variant_id: string;
          expected_qty: number;
          counted_qty: number | null;
          difference: number | null;
          counted_by: string | null;
          counted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          count_id: string;
          variant_id: string;
          expected_qty: number;
          counted_qty?: number | null;
          difference?: number | null;
          counted_by?: string | null;
          counted_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          count_id?: string;
          variant_id?: string;
          expected_qty?: number;
          counted_qty?: number | null;
          difference?: number | null;
          counted_by?: string | null;
          counted_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: "stock_count_items_organization_id_count_id_fkey"; columns: ["organization_id", "count_id"]; isOneToOne: false; referencedRelation: "stock_counts"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "stock_count_items_organization_id_variant_id_fkey"; columns: ["organization_id", "variant_id"]; isOneToOne: false; referencedRelation: "product_variants"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      stock_counts: {
        Row: {
          id: string;
          organization_id: string;
          number: string | null;
          warehouse_id: string;
          status: Database["public"]["Enums"]["stock_count_status"];
          notes: string | null;
          created_by: string | null;
          posted_by: string | null;
          created_at: string;
          posted_at: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          number?: string | null;
          warehouse_id: string;
          status?: Database["public"]["Enums"]["stock_count_status"];
          notes?: string | null;
          created_by?: string | null;
          posted_by?: string | null;
          created_at?: string;
          posted_at?: string | null;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          number?: string | null;
          warehouse_id?: string;
          status?: Database["public"]["Enums"]["stock_count_status"];
          notes?: string | null;
          created_by?: string | null;
          posted_by?: string | null;
          created_at?: string;
          posted_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "stock_counts_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
          { foreignKeyName: "stock_counts_organization_id_warehouse_id_fkey"; columns: ["organization_id", "warehouse_id"]; isOneToOne: false; referencedRelation: "warehouses"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      stock_transfer_items: {
        Row: {
          id: string;
          organization_id: string;
          transfer_id: string;
          variant_id: string;
          quantity: number;
          quantity_received: number | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          transfer_id: string;
          variant_id: string;
          quantity: number;
          quantity_received?: number | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          transfer_id?: string;
          variant_id?: string;
          quantity?: number;
          quantity_received?: number | null;
        };
        Relationships: [
          { foreignKeyName: "stock_transfer_items_organization_id_transfer_id_fkey"; columns: ["organization_id", "transfer_id"]; isOneToOne: false; referencedRelation: "stock_transfers"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "stock_transfer_items_organization_id_variant_id_fkey"; columns: ["organization_id", "variant_id"]; isOneToOne: false; referencedRelation: "product_variants"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      stock_transfers: {
        Row: {
          id: string;
          organization_id: string;
          number: string | null;
          from_warehouse_id: string;
          to_warehouse_id: string;
          status: Database["public"]["Enums"]["transfer_status"];
          notes: string | null;
          idempotency_key: string | null;
          created_by: string | null;
          dispatched_by: string | null;
          received_by: string | null;
          created_at: string;
          dispatched_at: string | null;
          received_at: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          number?: string | null;
          from_warehouse_id: string;
          to_warehouse_id: string;
          status?: Database["public"]["Enums"]["transfer_status"];
          notes?: string | null;
          idempotency_key?: string | null;
          created_by?: string | null;
          dispatched_by?: string | null;
          received_by?: string | null;
          created_at?: string;
          dispatched_at?: string | null;
          received_at?: string | null;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          number?: string | null;
          from_warehouse_id?: string;
          to_warehouse_id?: string;
          status?: Database["public"]["Enums"]["transfer_status"];
          notes?: string | null;
          idempotency_key?: string | null;
          created_by?: string | null;
          dispatched_by?: string | null;
          received_by?: string | null;
          created_at?: string;
          dispatched_at?: string | null;
          received_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "stock_transfers_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
          { foreignKeyName: "stock_transfers_organization_id_from_warehouse_id_fkey"; columns: ["organization_id", "from_warehouse_id"]; isOneToOne: false; referencedRelation: "warehouses"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "stock_transfers_organization_id_to_warehouse_id_fkey"; columns: ["organization_id", "to_warehouse_id"]; isOneToOne: false; referencedRelation: "warehouses"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      supplier_products: {
        Row: {
          id: string;
          organization_id: string;
          supplier_id: string;
          variant_id: string;
          supplier_sku: string | null;
          cost_price: number | null;
          lead_time_days: number | null;
          is_preferred: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          supplier_id: string;
          variant_id: string;
          supplier_sku?: string | null;
          cost_price?: number | null;
          lead_time_days?: number | null;
          is_preferred?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          supplier_id?: string;
          variant_id?: string;
          supplier_sku?: string | null;
          cost_price?: number | null;
          lead_time_days?: number | null;
          is_preferred?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "supplier_products_organization_id_supplier_id_fkey"; columns: ["organization_id", "supplier_id"]; isOneToOne: false; referencedRelation: "suppliers"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "supplier_products_organization_id_variant_id_fkey"; columns: ["organization_id", "variant_id"]; isOneToOne: false; referencedRelation: "product_variants"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      suppliers: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          legal_name: string | null;
          tax_id: string | null;
          email: string | null;
          phone: string | null;
          contact_name: string | null;
          address: string | null;
          city: string | null;
          payment_terms: string | null;
          lead_time_days: number | null;
          notes: string | null;
          is_active: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          legal_name?: string | null;
          tax_id?: string | null;
          email?: string | null;
          phone?: string | null;
          contact_name?: string | null;
          address?: string | null;
          city?: string | null;
          payment_terms?: string | null;
          lead_time_days?: number | null;
          notes?: string | null;
          is_active?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          legal_name?: string | null;
          tax_id?: string | null;
          email?: string | null;
          phone?: string | null;
          contact_name?: string | null;
          address?: string | null;
          city?: string | null;
          payment_terms?: string | null;
          lead_time_days?: number | null;
          notes?: string | null;
          is_active?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: "suppliers_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
        ];
      };
      units_of_measure: {
        Row: {
          id: string;
          organization_id: string;
          code: string;
          name: string;
          allows_decimals: boolean;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          code: string;
          name: string;
          allows_decimals?: boolean;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          code?: string;
          name?: string;
          allows_decimals?: boolean;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: "units_of_measure_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
        ];
      };
      user_profiles: {
        Row: {
          id: string;
          email: string;
          full_name: string | null;
          phone: string | null;
          avatar_path: string | null;
          default_organization_id: string | null;
          last_seen_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          full_name?: string | null;
          phone?: string | null;
          avatar_path?: string | null;
          default_organization_id?: string | null;
          last_seen_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string;
          full_name?: string | null;
          phone?: string | null;
          avatar_path?: string | null;
          default_organization_id?: string | null;
          last_seen_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "user_profiles_default_organization_id_fkey"; columns: ["default_organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
        ];
      };
      warehouse_locations: {
        Row: {
          id: string;
          organization_id: string;
          warehouse_id: string;
          code: string;
          sector: string | null;
          aisle: string | null;
          shelf: string | null;
          level: string | null;
          description: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          warehouse_id: string;
          code: string;
          sector?: string | null;
          aisle?: string | null;
          shelf?: string | null;
          level?: string | null;
          description?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          warehouse_id?: string;
          code?: string;
          sector?: string | null;
          aisle?: string | null;
          shelf?: string | null;
          level?: string | null;
          description?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: "warehouse_locations_organization_id_warehouse_id_fkey"; columns: ["organization_id", "warehouse_id"]; isOneToOne: false; referencedRelation: "warehouses"; referencedColumns: ["organization_id", "id"] },
        ];
      };
      warehouses: {
        Row: {
          id: string;
          organization_id: string;
          branch_id: string;
          name: string;
          code: string;
          address: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          branch_id: string;
          name: string;
          code: string;
          address?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          branch_id?: string;
          name?: string;
          code?: string;
          address?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: "warehouses_organization_id_branch_id_fkey"; columns: ["organization_id", "branch_id"]; isOneToOne: false; referencedRelation: "branches"; referencedColumns: ["organization_id", "id"] },
          { foreignKeyName: "warehouses_organization_id_fkey"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
        ];
      };
    };
    Views: {
      v_lot_stock: {
        Row: {
          organization_id: string | null;
          warehouse_id: string | null;
          variant_id: string | null;
          lot_code: string | null;
          expires_at: string | null;
          quantity: number | null;
        };
        Relationships: [
        ];
      };
      v_product_stock: {
        Row: {
          product_id: string | null;
          organization_id: string | null;
          sku: string | null;
          barcode: string | null;
          name: string | null;
          status: Database["public"]["Enums"]["product_status"] | null;
          category_id: string | null;
          category_name: string | null;
          brand_id: string | null;
          brand_name: string | null;
          unit_code: string | null;
          cost_price: number | null;
          sale_price: number | null;
          min_stock: number | null;
          max_stock: number | null;
          image_path: string | null;
          track_expiry: boolean | null;
          created_at: string | null;
          updated_at: string | null;
          on_hand: number | null;
          reserved: number | null;
          committed: number | null;
          in_transit: number | null;
          available: number | null;
          stock_value: number | null;
          is_low_stock: boolean | null;
          variant_count: number | null;
        };
        Relationships: [
        ];
      };
      v_stock_by_location: {
        Row: {
          organization_id: string | null;
          warehouse_id: string | null;
          location_id: string | null;
          variant_id: string | null;
          quantity: number | null;
        };
        Relationships: [
        ];
      };
    };
    Functions: {
      accept_invitation: { Args: { p_token: string }; Returns: string };
      anonymize_customer: { Args: { p_customer_id: string; p_request_id?: string }; Returns: undefined };
      cancel_sales_order: { Args: { p_sales_order_id: string }; Returns: Database["public"]["Tables"]["sales_orders"]["Row"] };
      cancel_stock_count: { Args: { p_count_id: string }; Returns: Database["public"]["Tables"]["stock_counts"]["Row"] };
      cancel_stock_transfer: { Args: { p_transfer_id: string }; Returns: Database["public"]["Tables"]["stock_transfers"]["Row"] };
      confirm_sales_order: { Args: { p_sales_order_id: string }; Returns: Database["public"]["Tables"]["sales_orders"]["Row"] };
      create_demo_organization: { Args: Record<PropertyKey, never>; Returns: Database["public"]["Tables"]["organizations"]["Row"] };
      create_invitation: { Args: { p_organization_id: string; p_email: string; p_role_id: string; p_all_branches?: boolean; p_branch_ids?: string[] }; Returns: { invitation_id: string; token: string; expires_at: string }[] };
      create_organization: { Args: { p_name: string; p_legal_name?: string; p_tax_id?: string; p_currency?: string; p_timezone?: string; p_is_demo?: boolean }; Returns: Database["public"]["Tables"]["organizations"]["Row"] };
      create_sales_return: { Args: { p_sales_order_id: string; p_items: Json; p_reason: string; p_idempotency_key: string; p_is_exchange?: boolean; p_warehouse_id?: string }; Returns: Database["public"]["Tables"]["sales_returns"]["Row"] };
      create_stock_count: { Args: { p_organization_id: string; p_warehouse_id: string; p_category_id?: string; p_notes?: string }; Returns: Database["public"]["Tables"]["stock_counts"]["Row"] };
      create_stock_transfer: { Args: { p_organization_id: string; p_from_warehouse_id: string; p_to_warehouse_id: string; p_items: Json; p_idempotency_key: string; p_notes?: string }; Returns: Database["public"]["Tables"]["stock_transfers"]["Row"] };
      dashboard_commercial: { Args: { p_organization_id: string; p_days?: number }; Returns: { sales_total: number; sales_count: number; sales_prev_total: number; pending_sales_orders: number; open_quotes: number; purchases_total: number; pending_purchase_orders: number }[] };
      dashboard_inventory: { Args: { p_organization_id: string }; Returns: { active_products: number; units_on_hand: number; units_available: number; inventory_value: number; low_stock_count: number; out_of_stock_count: number }[] };
      delete_demo_organization: { Args: { p_organization_id: string }; Returns: undefined };
      delete_role: { Args: { p_role_id: string }; Returns: undefined };
      dispatch_stock_transfer: { Args: { p_transfer_id: string }; Returns: Database["public"]["Tables"]["stock_transfers"]["Row"] };
      export_my_data: { Args: Record<PropertyKey, never>; Returns: Json };
      get_invitation_preview: { Args: { p_token: string }; Returns: { organization_name: string; role_name: string; email_hint: string; expires_at: string }[] };
      get_my_organizations: { Args: Record<PropertyKey, never>; Returns: { organization_id: string; name: string; logo_path: string; is_demo: boolean; role_key: string; role_name: string; currency: string; timezone: string; locale: string }[] };
      get_my_permissions: { Args: { p_organization_id: string }; Returns: string[] };
      get_my_profile: { Args: Record<PropertyKey, never>; Returns: { id: string; email: string; full_name: string; phone: string; avatar_path: string; default_organization_id: string; last_seen_at: string; is_platform_admin: boolean }[] };
      get_organization_members: { Args: { p_organization_id: string }; Returns: { member_id: string; user_id: string; full_name: string; email: string; role_id: string; role_name: string; status: Database["public"]["Enums"]["member_status"]; all_branches: boolean; branch_ids: string[]; job_title: string; last_access_at: string; created_at: string }[] };
      mark_all_notifications_read: { Args: { p_organization_id: string }; Returns: number };
      platform_set_organization_status: { Args: { p_organization_id: string; p_status: Database["public"]["Enums"]["organization_status"] }; Returns: undefined };
      post_stock_count: { Args: { p_count_id: string }; Returns: Database["public"]["Tables"]["stock_counts"]["Row"] };
      receive_purchase_order: { Args: { p_purchase_order_id: string; p_items: Json; p_idempotency_key: string; p_supplier_document?: string; p_notes?: string; p_update_product_cost?: boolean }; Returns: Database["public"]["Tables"]["purchase_receipts"]["Row"] };
      receive_stock_transfer: { Args: { p_transfer_id: string; p_items?: Json }; Returns: Database["public"]["Tables"]["stock_transfers"]["Row"] };
      refresh_expiry_alerts: { Args: { p_organization_id: string }; Returns: number };
      register_stock_movement: { Args: { p_organization_id: string; p_variant_id: string; p_warehouse_id: string; p_movement_type: Database["public"]["Enums"]["movement_type"]; p_quantity: number; p_idempotency_key: string; p_unit_cost?: number; p_location_id?: string; p_lot_code?: string; p_expires_at?: string; p_reason?: string; p_occurred_at?: string }; Returns: Database["public"]["Tables"]["inventory_movements"]["Row"] };
      reorder_suggestions: { Args: { p_organization_id: string }; Returns: { product_id: string; variant_id: string; sku: string; name: string; on_hand: number; incoming: number; min_stock: number; max_stock: number; suggested_qty: number; supplier_id: string; supplier_name: string; unit_cost: number }[] };
      report_client_error: { Args: { p_organization_id: string; p_message: string; p_path?: string }; Returns: undefined };
      report_finance_by_month: { Args: { p_organization_id: string; p_from: string; p_to: string }; Returns: { period: string; income: number; expense: number; balance: number }[] };
      report_inventory_rotation: { Args: { p_organization_id: string; p_from: string; p_to: string }; Returns: { product_id: string; sku: string; name: string; units_sold: number; avg_stock: number; rotation: number; days_of_stock: number }[] };
      report_inventory_valuation: { Args: { p_organization_id: string; p_warehouse_id?: string; p_category_id?: string }; Returns: { product_id: string; sku: string; name: string; variant_name: string; category_name: string; warehouse_id: string; warehouse_name: string; on_hand: number; reserved: number; available: number; avg_cost: number; stock_value: number }[] };
      report_movements_summary: { Args: { p_organization_id: string; p_from: string; p_to: string; p_warehouse_id?: string }; Returns: { movement_type: Database["public"]["Enums"]["movement_type"]; movements: number; units: number; value: number }[] };
      report_profitability: { Args: { p_organization_id: string; p_from: string; p_to: string }; Returns: { revenue: number; cost_of_goods: number; gross_margin: number; gross_margin_pct: number; other_income: number; operating_expenses: number; other_expenses: number; net_result: number }[] };
      report_purchases_by_supplier: { Args: { p_organization_id: string; p_from: string; p_to: string }; Returns: { supplier_id: string; supplier_name: string; orders: number; total: number; pending_total: number; avg_lead_days: number }[] };
      report_sales_by_period: { Args: { p_organization_id: string; p_from: string; p_to: string; p_bucket?: string; p_warehouse_id?: string }; Returns: { period: string; orders: number; revenue: number; cost: number; margin: number }[] };
      report_stale_products: { Args: { p_organization_id: string; p_days?: number }; Returns: { product_id: string; sku: string; name: string; on_hand: number; stock_value: number; last_outbound_at: string }[] };
      report_stock_evolution: { Args: { p_organization_id: string; p_days?: number }; Returns: { day: string; units: number }[] };
      report_top_products: { Args: { p_organization_id: string; p_from: string; p_to: string; p_limit?: number; p_warehouse_id?: string; p_category_id?: string }; Returns: { product_id: string; sku: string; name: string; category_name: string; units: number; revenue: number; cost: number }[] };
      revoke_invitation: { Args: { p_invitation_id: string }; Returns: undefined };
      save_purchase_order: { Args: { p_organization_id: string; p_header: Json; p_items: Json; p_purchase_order_id?: string }; Returns: Database["public"]["Tables"]["purchase_orders"]["Row"] };
      save_role: { Args: { p_organization_id: string; p_name: string; p_description: string; p_permissions: string[]; p_role_id?: string }; Returns: Database["public"]["Tables"]["roles"]["Row"] };
      save_sales_order: { Args: { p_organization_id: string; p_header: Json; p_items: Json; p_sales_order_id?: string }; Returns: Database["public"]["Tables"]["sales_orders"]["Row"] };
      search_global: { Args: { p_organization_id: string; p_query: string; p_limit?: number }; Returns: { entity: string; id: string; title: string; subtitle: string; link: string }[] };
      set_purchase_order_status: { Args: { p_purchase_order_id: string; p_status: Database["public"]["Enums"]["purchase_order_status"] }; Returns: Database["public"]["Tables"]["purchase_orders"]["Row"] };
      ship_sales_order: { Args: { p_sales_order_id: string; p_idempotency_key: string; p_items?: Json }; Returns: Database["public"]["Tables"]["sales_orders"]["Row"] };
      touch_last_access: { Args: { p_organization_id: string }; Returns: undefined };
      update_member: { Args: { p_member_id: string; p_role_id: string; p_status: Database["public"]["Enums"]["member_status"]; p_all_branches: boolean; p_branch_ids?: string[]; p_job_title?: string }; Returns: Database["public"]["Tables"]["organization_members"]["Row"] };
    };
    Enums: {
      customer_status: "lead" | "active" | "inactive";
      dsr_status: "received" | "in_progress" | "completed" | "rejected";
      dsr_type: "access" | "rectification" | "update" | "deletion" | "confidentiality";
      finance_kind: "income" | "expense";
      interaction_kind: "note" | "call" | "meeting" | "email" | "task";
      member_status: "active" | "suspended";
      movement_type: "initial" | "manual_in" | "manual_out" | "adjustment_in" | "adjustment_out" | "loss" | "purchase_receipt" | "supplier_return" | "sale_shipment" | "customer_return" | "transfer_out" | "transfer_in" | "count_adjustment";
      notification_severity: "info" | "warning" | "critical";
      organization_status: "active" | "suspended";
      party_kind: "person" | "company";
      product_status: "active" | "inactive" | "discontinued";
      purchase_order_status: "quote_requested" | "draft" | "ordered" | "partially_received" | "received" | "cancelled";
      sales_order_status: "quote" | "confirmed" | "partially_shipped" | "shipped" | "cancelled";
      stock_count_status: "draft" | "posted" | "cancelled";
      transfer_status: "pending" | "in_transit" | "received" | "cancelled";
    };
    CompositeTypes: { [_ in never]: never };
  };
};

type PublicSchema = Database["public"];
export type Tables<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Row"];
export type TablesInsert<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Insert"];
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Update"];
export type Views<T extends keyof PublicSchema["Views"]> = PublicSchema["Views"][T]["Row"];
export type Enums<T extends keyof PublicSchema["Enums"]> = PublicSchema["Enums"][T];
export type FunctionReturns<T extends keyof PublicSchema["Functions"]> = PublicSchema["Functions"][T]["Returns"];
