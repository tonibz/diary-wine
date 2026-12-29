export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      ai_usage: {
        Row: {
          created_at: string
          id: string
          kind: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          user_id?: string | null
        }
        Relationships: []
      }
      appellations: {
        Row: {
          country: string | null
          grape_count: number | null
          grapes: Json | null
          id: string
          name: string
          norm_name: string
          region: string | null
          source: string | null
          typical_colour: string | null
          wikipedia_langs: string | null
          wikipedia_title: string | null
        }
        ComputedFields: never
        Insert: {
          country?: string | null
          grape_count?: number | null
          grapes?: Json | null
          id?: string
          name: string
          norm_name: string
          region?: string | null
          source?: string | null
          typical_colour?: string | null
          wikipedia_langs?: string | null
          wikipedia_title?: string | null
        }
        Update: {
          country?: string | null
          grape_count?: number | null
          grapes?: Json | null
          id?: string
          name?: string
          norm_name?: string
          region?: string | null
          source?: string | null
          typical_colour?: string | null
          wikipedia_langs?: string | null
          wikipedia_title?: string | null
        }
        Relationships: []
      }
      appellations_backup_20260921: {
        Row: {
          country: string | null
          grape_count: number | null
          grapes: Json | null
          id: string | null
          name: string | null
          norm_name: string | null
          region: string | null
          source: string | null
          typical_colour: string | null
          wikipedia_langs: string | null
          wikipedia_title: string | null
        }
        ComputedFields: never
        Insert: {
          country?: string | null
          grape_count?: number | null
          grapes?: Json | null
          id?: string | null
          name?: string | null
          norm_name?: string | null
          region?: string | null
          source?: string | null
          typical_colour?: string | null
          wikipedia_langs?: string | null
          wikipedia_title?: string | null
        }
        Update: {
          country?: string | null
          grape_count?: number | null
          grapes?: Json | null
          id?: string | null
          name?: string | null
          norm_name?: string | null
          region?: string | null
          source?: string | null
          typical_colour?: string | null
          wikipedia_langs?: string | null
          wikipedia_title?: string | null
        }
        Relationships: []
      }
      entries: {
        Row: {
          back_photo_url: string | null
          company: string | null
          created_at: string
          id: string
          label_photo: string | null
          notes: string | null
          photo_url: string | null
          place: string | null
          price_context:
            | Database["public"]["Enums"]["price_context_kind"]
            | null
          price_currency: string | null
          price_paid: number | null
          rating: number | null
          status: Database["public"]["Enums"]["entry_status"]
          tasted_on: string
          user_id: string
          wine_vintage_id: string
        }
        ComputedFields: never
        Insert: {
          back_photo_url?: string | null
          company?: string | null
          created_at?: string
          id?: string
          label_photo?: string | null
          notes?: string | null
          photo_url?: string | null
          place?: string | null
          price_context?:
            | Database["public"]["Enums"]["price_context_kind"]
            | null
          price_currency?: string | null
          price_paid?: number | null
          rating?: number | null
          status?: Database["public"]["Enums"]["entry_status"]
          tasted_on?: string
          user_id: string
          wine_vintage_id: string
        }
        Update: {
          back_photo_url?: string | null
          company?: string | null
          created_at?: string
          id?: string
          label_photo?: string | null
          notes?: string | null
          photo_url?: string | null
          place?: string | null
          price_context?:
            | Database["public"]["Enums"]["price_context_kind"]
            | null
          price_currency?: string | null
          price_paid?: number | null
          rating?: number | null
          status?: Database["public"]["Enums"]["entry_status"]
          tasted_on?: string
          user_id?: string
          wine_vintage_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "entries_wine_vintage_id_fkey"
            columns: ["wine_vintage_id"]
            isOneToOne: false
            referencedRelation: "wine_vintages"
            referencedColumns: ["id"]
          },
        ]
      }
      eval_judgements: {
        Row: {
          back: Json | null
          created_at: string | null
          error: string | null
          front: Json | null
          id: string
          input_tokens: number | null
          judge_model: string
          output_tokens: number | null
          prompt_hash: string
          raw_response: Json | null
          recognition_id: string
        }
        ComputedFields: never
        Insert: {
          back?: Json | null
          created_at?: string | null
          error?: string | null
          front?: Json | null
          id?: string
          input_tokens?: number | null
          judge_model: string
          output_tokens?: number | null
          prompt_hash: string
          raw_response?: Json | null
          recognition_id: string
        }
        Update: {
          back?: Json | null
          created_at?: string | null
          error?: string | null
          front?: Json | null
          id?: string
          input_tokens?: number | null
          judge_model?: string
          output_tokens?: number | null
          prompt_hash?: string
          raw_response?: Json | null
          recognition_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "eval_judgements_recognition_id_fkey"
            columns: ["recognition_id"]
            isOneToOne: false
            referencedRelation: "recognitions"
            referencedColumns: ["id"]
          },
        ]
      }
      eval_runs: {
        Row: {
          condition: string
          created_at: string | null
          error: string | null
          id: string
          input_tokens: number | null
          model_name: string
          output_tokens: number | null
          parsed: Json | null
          prompt_hash: string
          raw_response: Json | null
          recognition_id: string
        }
        ComputedFields: never
        Insert: {
          condition: string
          created_at?: string | null
          error?: string | null
          id?: string
          input_tokens?: number | null
          model_name: string
          output_tokens?: number | null
          parsed?: Json | null
          prompt_hash: string
          raw_response?: Json | null
          recognition_id: string
        }
        Update: {
          condition?: string
          created_at?: string | null
          error?: string | null
          id?: string
          input_tokens?: number | null
          model_name?: string
          output_tokens?: number | null
          parsed?: Json | null
          prompt_hash?: string
          raw_response?: Json | null
          recognition_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "eval_runs_recognition_id_fkey"
            columns: ["recognition_id"]
            isOneToOne: false
            referencedRelation: "recognitions"
            referencedColumns: ["id"]
          },
        ]
      }
      inference_checks: {
        Row: {
          agrees: boolean | null
          appellation_match_score: number | null
          appellation_matched: string | null
          created_at: string
          field: string
          id: string
          model_value: Json | null
          overlap_count: number | null
          recognition_id: string
          reference_count: number | null
          reference_value: Json | null
          user_resolved_to: string | null
        }
        ComputedFields: never
        Insert: {
          agrees?: boolean | null
          appellation_match_score?: number | null
          appellation_matched?: string | null
          created_at?: string
          field: string
          id?: string
          model_value?: Json | null
          overlap_count?: number | null
          recognition_id: string
          reference_count?: number | null
          reference_value?: Json | null
          user_resolved_to?: string | null
        }
        Update: {
          agrees?: boolean | null
          appellation_match_score?: number | null
          appellation_matched?: string | null
          created_at?: string
          field?: string
          id?: string
          model_value?: Json | null
          overlap_count?: number | null
          recognition_id?: string
          reference_count?: number | null
          reference_value?: Json | null
          user_resolved_to?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inference_checks_recognition_id_fkey"
            columns: ["recognition_id"]
            isOneToOne: false
            referencedRelation: "recognitions"
            referencedColumns: ["id"]
          },
        ]
      }
      match_decisions: {
        Row: {
          candidate_wine_id: string | null
          created_at: string
          decision: Database["public"]["Enums"]["match_decision_kind"]
          id: string
          new_name: string
          new_producer: string | null
          new_vintage: number | null
          sim_model_prob: number | null
          sim_model_version: string | null
          sim_ms: number | null
          sim_orb_inliers: number | null
          sim_text_name: number | null
          sim_text_producer: number | null
          similarity_score: number | null
          user_id: string
          visual_confidence: number | null
          visual_reason: string | null
          visual_same_wine: boolean | null
        }
        ComputedFields: never
        Insert: {
          candidate_wine_id?: string | null
          created_at?: string
          decision: Database["public"]["Enums"]["match_decision_kind"]
          id?: string
          new_name: string
          new_producer?: string | null
          new_vintage?: number | null
          sim_model_prob?: number | null
          sim_model_version?: string | null
          sim_ms?: number | null
          sim_orb_inliers?: number | null
          sim_text_name?: number | null
          sim_text_producer?: number | null
          similarity_score?: number | null
          user_id: string
          visual_confidence?: number | null
          visual_reason?: string | null
          visual_same_wine?: boolean | null
        }
        Update: {
          candidate_wine_id?: string | null
          created_at?: string
          decision?: Database["public"]["Enums"]["match_decision_kind"]
          id?: string
          new_name?: string
          new_producer?: string | null
          new_vintage?: number | null
          sim_model_prob?: number | null
          sim_model_version?: string | null
          sim_ms?: number | null
          sim_orb_inliers?: number | null
          sim_text_name?: number | null
          sim_text_producer?: number | null
          similarity_score?: number | null
          user_id?: string
          visual_confidence?: number | null
          visual_reason?: string | null
          visual_same_wine?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "match_decisions_candidate_wine_id_fkey"
            columns: ["candidate_wine_id"]
            isOneToOne: false
            referencedRelation: "wines"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_items: {
        Row: {
          attributes: NonNullable<Json>
          by_the_glass: boolean
          created_at: string
          currency: string | null
          glass_price: number | null
          grapes: Json | null
          id: string
          item_confidence: number | null
          match_score: number | null
          matched_wine_id: string | null
          menu_scan_id: string
          page_heading: string | null
          parsed_name: string | null
          parsed_producer: string | null
          parsed_vintage: number | null
          position: number | null
          price: number | null
          prices: Json | null
          raw_text: string | null
          rejected: boolean
          section_heading: string | null
          serving_basis: string
          truncated: boolean
          wine_type: string | null
        }
        ComputedFields: never
        Insert: {
          attributes?: NonNullable<Json>
          by_the_glass?: boolean
          created_at?: string
          currency?: string | null
          glass_price?: number | null
          grapes?: Json | null
          id?: string
          item_confidence?: number | null
          match_score?: number | null
          matched_wine_id?: string | null
          menu_scan_id: string
          page_heading?: string | null
          parsed_name?: string | null
          parsed_producer?: string | null
          parsed_vintage?: number | null
          position?: number | null
          price?: number | null
          prices?: Json | null
          raw_text?: string | null
          rejected?: boolean
          section_heading?: string | null
          serving_basis?: string
          truncated?: boolean
          wine_type?: string | null
        }
        Update: {
          attributes?: NonNullable<Json>
          by_the_glass?: boolean
          created_at?: string
          currency?: string | null
          glass_price?: number | null
          grapes?: Json | null
          id?: string
          item_confidence?: number | null
          match_score?: number | null
          matched_wine_id?: string | null
          menu_scan_id?: string
          page_heading?: string | null
          parsed_name?: string | null
          parsed_producer?: string | null
          parsed_vintage?: number | null
          position?: number | null
          price?: number | null
          prices?: Json | null
          raw_text?: string | null
          rejected?: boolean
          section_heading?: string | null
          serving_basis?: string
          truncated?: boolean
          wine_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "menu_items_matched_wine_id_fkey"
            columns: ["matched_wine_id"]
            isOneToOne: false
            referencedRelation: "wines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "menu_items_menu_scan_id_fkey"
            columns: ["menu_scan_id"]
            isOneToOne: false
            referencedRelation: "menu_scans"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_scans: {
        Row: {
          city: string | null
          country: string | null
          country_code: string | null
          created_at: string
          currency: string | null
          id: string
          photo_path: string | null
          raw_response: Json | null
          restaurant_name: string | null
          restaurant_unknown: boolean
          scanned_at: string
          scanned_by: string | null
          skipped_categories: NonNullable<Json>
          skipped_count: number
          superseded: boolean
          superseded_by: string | null
          user_id: string
          venue_note: string | null
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          country?: string | null
          country_code?: string | null
          created_at?: string
          currency?: string | null
          id?: string
          photo_path?: string | null
          raw_response?: Json | null
          restaurant_name?: string | null
          restaurant_unknown?: boolean
          scanned_at?: string
          scanned_by?: string | null
          skipped_categories?: NonNullable<Json>
          skipped_count?: number
          superseded?: boolean
          superseded_by?: string | null
          user_id: string
          venue_note?: string | null
        }
        Update: {
          city?: string | null
          country?: string | null
          country_code?: string | null
          created_at?: string
          currency?: string | null
          id?: string
          photo_path?: string | null
          raw_response?: Json | null
          restaurant_name?: string | null
          restaurant_unknown?: boolean
          scanned_at?: string
          scanned_by?: string | null
          skipped_categories?: NonNullable<Json>
          skipped_count?: number
          superseded?: boolean
          superseded_by?: string | null
          user_id?: string
          venue_note?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "menu_scans_superseded_by_fkey"
            columns: ["superseded_by"]
            isOneToOne: false
            referencedRelation: "menu_scans"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          gps_lookup_enabled: boolean
          id: string
          language: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string | null
          gps_lookup_enabled?: boolean
          id: string
          language?: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          gps_lookup_enabled?: boolean
          id?: string
          language?: string
        }
        Relationships: []
      }
      recognition_cache: {
        Row: {
          back_image_hash: string | null
          created_at: string
          hit_count: number
          id: string
          image_hash: string
          model_name: string
          prompt_hash: string
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          back_image_hash?: string | null
          created_at?: string
          hit_count?: number
          id?: string
          image_hash: string
          model_name: string
          prompt_hash: string
          result: NonNullable<Json>
        }
        Update: {
          back_image_hash?: string | null
          created_at?: string
          hit_count?: number
          id?: string
          image_hash?: string
          model_name?: string
          prompt_hash?: string
          result?: NonNullable<Json>
        }
        Relationships: []
      }
      recognitions: {
        Row: {
          cache_hit: boolean
          confidence: number | null
          corrected_fields: Json | null
          created_at: string
          entry_id: string | null
          id: string
          inferred_fields: Json | null
          model_name: string | null
          photo_path: string
          prompt_hash: string | null
          raw_response: Json | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cache_hit?: boolean
          confidence?: number | null
          corrected_fields?: Json | null
          created_at?: string
          entry_id?: string | null
          id?: string
          inferred_fields?: Json | null
          model_name?: string | null
          photo_path: string
          prompt_hash?: string | null
          raw_response?: Json | null
          user_id: string
        }
        Update: {
          cache_hit?: boolean
          confidence?: number | null
          corrected_fields?: Json | null
          created_at?: string
          entry_id?: string | null
          id?: string
          inferred_fields?: Json | null
          model_name?: string | null
          photo_path?: string
          prompt_hash?: string | null
          raw_response?: Json | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recognitions_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "entries"
            referencedColumns: ["id"]
          },
        ]
      }
      recommendations: {
        Row: {
          acted_on: boolean
          created_at: string
          id: string
          menu_item_id: string
          menu_scan_id: string
          profile_entry_count: number
          rank: number | null
          reason: string | null
          score: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          acted_on?: boolean
          created_at?: string
          id?: string
          menu_item_id: string
          menu_scan_id: string
          profile_entry_count?: number
          rank?: number | null
          reason?: string | null
          score?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          acted_on?: boolean
          created_at?: string
          id?: string
          menu_item_id?: string
          menu_scan_id?: string
          profile_entry_count?: number
          rank?: number | null
          reason?: string | null
          score?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recommendations_menu_item_id_fkey"
            columns: ["menu_item_id"]
            isOneToOne: false
            referencedRelation: "menu_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recommendations_menu_scan_id_fkey"
            columns: ["menu_scan_id"]
            isOneToOne: false
            referencedRelation: "menu_scans"
            referencedColumns: ["id"]
          },
        ]
      }
      taste_profiles: {
        Row: {
          avg_alcohol: number | null
          avg_vintage_age: number | null
          entry_count: number
          top_countries: Json | null
          top_grapes: Json | null
          type_split: Json | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          avg_alcohol?: number | null
          avg_vintage_age?: number | null
          entry_count?: number
          top_countries?: Json | null
          top_grapes?: Json | null
          type_split?: Json | null
          updated_at?: string
          user_id: string
        }
        Update: {
          avg_alcohol?: number | null
          avg_vintage_age?: number | null
          entry_count?: number
          top_countries?: Json | null
          top_grapes?: Json | null
          type_split?: Json | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      wine_aliases: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          raw_name: string
          raw_producer: string | null
          source: Database["public"]["Enums"]["wine_data_source"]
          wine_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          raw_name: string
          raw_producer?: string | null
          source?: Database["public"]["Enums"]["wine_data_source"]
          wine_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          raw_name?: string
          raw_producer?: string | null
          source?: Database["public"]["Enums"]["wine_data_source"]
          wine_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wine_aliases_wine_id_fkey"
            columns: ["wine_id"]
            isOneToOne: false
            referencedRelation: "wines"
            referencedColumns: ["id"]
          },
        ]
      }
      wine_edits: {
        Row: {
          created_at: string
          field_name: string
          id: string
          new_value: string | null
          old_value: string | null
          user_id: string
          wine_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          field_name: string
          id?: string
          new_value?: string | null
          old_value?: string | null
          user_id: string
          wine_id: string
        }
        Update: {
          created_at?: string
          field_name?: string
          id?: string
          new_value?: string | null
          old_value?: string | null
          user_id?: string
          wine_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wine_edits_wine_id_fkey"
            columns: ["wine_id"]
            isOneToOne: false
            referencedRelation: "wines"
            referencedColumns: ["id"]
          },
        ]
      }
      wine_vintages: {
        Row: {
          alcohol_percent: number | null
          created_at: string
          id: string
          vintage: number | null
          wine_id: string
        }
        ComputedFields: never
        Insert: {
          alcohol_percent?: number | null
          created_at?: string
          id?: string
          vintage?: number | null
          wine_id: string
        }
        Update: {
          alcohol_percent?: number | null
          created_at?: string
          id?: string
          vintage?: number | null
          wine_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wine_vintages_wine_id_fkey"
            columns: ["wine_id"]
            isOneToOne: false
            referencedRelation: "wines"
            referencedColumns: ["id"]
          },
        ]
      }
      wines: {
        Row: {
          appellation: string | null
          classification: string | null
          country: string | null
          created_at: string
          created_by: string | null
          data_source: Database["public"]["Enums"]["wine_data_source"]
          field_sources: NonNullable<Json>
          grapes: string[] | null
          id: string
          label_image_url: string | null
          name: string
          norm_name: string | null
          norm_producer: string | null
          producer: string | null
          region: string | null
          wine_type: Database["public"]["Enums"]["wine_type"] | null
        }
        ComputedFields: never
        Insert: {
          appellation?: string | null
          classification?: string | null
          country?: string | null
          created_at?: string
          created_by?: string | null
          data_source?: Database["public"]["Enums"]["wine_data_source"]
          field_sources?: NonNullable<Json>
          grapes?: string[] | null
          id?: string
          label_image_url?: string | null
          name: string
          norm_name?: string | null
          norm_producer?: string | null
          producer?: string | null
          region?: string | null
          wine_type?: Database["public"]["Enums"]["wine_type"] | null
        }
        Update: {
          appellation?: string | null
          classification?: string | null
          country?: string | null
          created_at?: string
          created_by?: string | null
          data_source?: Database["public"]["Enums"]["wine_data_source"]
          field_sources?: NonNullable<Json>
          grapes?: string[] | null
          id?: string
          label_image_url?: string | null
          name?: string
          norm_name?: string | null
          norm_producer?: string | null
          producer?: string | null
          region?: string | null
          wine_type?: Database["public"]["Enums"]["wine_type"] | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      consume_ai_quota: {
        Args: { _kind: string; _user_id: string }
        Returns: Json
      }
      find_wine_match: {
        Args: { _name: string; _producer: string }
        Returns: {
          country: string
          id: string
          name: string
          producer: string
          region: string
          score: number
        }[]
      }
      find_wine_matches: {
        Args: { _names: string[]; _producers: string[] }
        Returns: {
          country: string
          id: string
          idx: number
          name: string
          producer: string
          region: string
          score: number
        }[]
      }
      lookup_appellation: {
        Args: { _name: string }
        Returns: {
          country: string
          grape_count: number
          grapes: Json
          id: string
          name: string
          region: string
          score: number
          typical_colour: string
        }[]
      }
      lookup_appellations: {
        Args: { _names: string[] }
        Returns: {
          country: string
          grape_count: number
          grapes: Json
          id: string
          idx: number
          name: string
          region: string
          score: number
          typical_colour: string
        }[]
      }
      normalize_wine_text: { Args: { t: string }; Returns: string }
      show_limit: { Args: Record<PropertyKey, never>; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      unaccent: { Args: { "": string }; Returns: string }
    }
    Enums: {
      entry_status: "tasted" | "interested"
      match_decision_kind:
        | "auto_merge"
        | "user_merge"
        | "user_rejected"
        | "auto_new"
        | "auto_merge_visual"
        | "auto_new_visual"
        | "auto_new_no_photo"
      price_context_kind: "restaurant" | "shop" | "online" | "other"
      wine_data_source: "label" | "inferred" | "user"
      wine_type:
        | "red"
        | "white"
        | "rose"
        | "orange"
        | "sparkling"
        | "dessert"
        | "fortified"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      entry_status: ["tasted", "interested"],
      match_decision_kind: [
        "auto_merge",
        "user_merge",
        "user_rejected",
        "auto_new",
        "auto_merge_visual",
        "auto_new_visual",
        "auto_new_no_photo",
      ],
      price_context_kind: ["restaurant", "shop", "online", "other"],
      wine_data_source: ["label", "inferred", "user"],
      wine_type: [
        "red",
        "white",
        "rose",
        "orange",
        "sparkling",
        "dessert",
        "fortified",
      ],
    },
  },
} as const
