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
      action_limits: {
        Row: {
          actor_hash: string
          hits: number
          surface: string
          window_start: string
          workspace_id: string
        }
        Insert: {
          actor_hash: string
          hits?: number
          surface: string
          window_start?: string
          workspace_id: string
        }
        Update: {
          actor_hash?: string
          hits?: number
          surface?: string
          window_start?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "action_limits_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_dispatch_usage: {
        Row: { count: number; day: string; kind: string }
        Insert: { count: number; day: string; kind: string }
        Update: { count?: number; day?: string; kind?: string }
        Relationships: []
      }
      ai_moderation_usage: {
        Row: { count: number; day: string; workspace_id: string }
        Insert: { count: number; day: string; workspace_id: string }
        Update: { count?: number; day?: string; workspace_id?: string }
        Relationships: [
          {
            foreignKeyName: "ai_moderation_usage_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_name_usage: {
        Row: { count: number; day: string; workspace_id: string }
        Insert: { count: number; day: string; workspace_id: string }
        Update: { count?: number; day?: string; workspace_id?: string }
        Relationships: [
          {
            foreignKeyName: "ai_name_usage_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      answer_mail_global_usage: {
        Row: { count: number; day: string }
        Insert: { count: number; day: string }
        Update: { count?: number; day?: string }
        Relationships: []
      }
      answer_mail_usage: {
        Row: { count: number; day: string; workspace_id: string }
        Insert: { count: number; day: string; workspace_id: string }
        Update: { count?: number; day?: string; workspace_id?: string }
        Relationships: [
          {
            foreignKeyName: "answer_mail_usage_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      answer_sends: {
        Row: { id: string; room_id: string; kind: string; started_at: string; result: string; message_id: string | null }
        Insert: { id?: string; room_id: string; kind?: string; started_at?: string; result?: string; message_id?: string | null }
        Update: { result?: string; message_id?: string | null }
        Relationships: [{ foreignKeyName: "answer_sends_room_id_fkey"; columns: ["room_id"]; isOneToOne: false; referencedRelation: "rooms"; referencedColumns: ["id"] }]
      }
      answer_send_questions: {
        Row: { question_id: string; send_id: string }
        Insert: { question_id: string; send_id: string }
        Update: never
        Relationships: [
          { foreignKeyName: "answer_send_questions_question_id_fkey"; columns: ["question_id"]; isOneToOne: true; referencedRelation: "questions"; referencedColumns: ["id"] },
          { foreignKeyName: "answer_send_questions_send_id_fkey"; columns: ["send_id"]; isOneToOne: false; referencedRelation: "answer_sends"; referencedColumns: ["id"] },
        ]
      }
      answer_follows: {
        Row: { participant_id: string; room_id: string; clerk_user_id: string; group_id: string; stop_hash: string | null; created_at: string }
        Insert: { participant_id: string; room_id: string; clerk_user_id: string; group_id: string; stop_hash?: string | null; created_at?: string }
        Update: { participant_id?: string; room_id?: string; clerk_user_id?: string; group_id?: string; stop_hash?: string | null; created_at?: string }
        Relationships: [{
          foreignKeyName: "answer_follows_participant_id_room_id_fkey"
          columns: ["participant_id", "room_id"]
          isOneToOne: false
          referencedRelation: "participants"
          referencedColumns: ["id", "room_id"]
        }]
      }
      api_tokens: {
        Row: {
          created_at: string
          hash: string
          id: string
          kid: string
          last_used_at: string | null
          name: string
          revoked_at: string | null
          scopes: string[]
          workspace_id: string
        }
        Insert: {
          created_at?: string
          hash: string
          id?: string
          kid: string
          last_used_at?: string | null
          name: string
          revoked_at?: string | null
          scopes: string[]
          workspace_id: string
        }
        Update: {
          created_at?: string
          hash?: string
          id?: string
          kid?: string
          last_used_at?: string | null
          name?: string
          revoked_at?: string | null
          scopes?: string[]
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "api_tokens_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      close_emails: {
        Row: {
          session_id: string | null
          closed_at: string
          first_attempt_at: string | null
          id: string
          lease_until: string | null
          payload_hash: string | null
          provider_id: string | null
          questions: Json
          recipient_hash: string
          room_id: string
          room_name: string
          snapshot_revision: number
          status: string
        }
        Insert: {
          session_id?: string | null
          closed_at: string
          first_attempt_at?: string | null
          id?: string
          lease_until?: string | null
          payload_hash?: string | null
          provider_id?: string | null
          questions: Json
          recipient_hash: string
          room_id: string
          room_name: string
          snapshot_revision?: number
          status?: string
        }
        Update: {
          session_id?: string | null
          closed_at?: string
          first_attempt_at?: string | null
          id?: string
          lease_until?: string | null
          payload_hash?: string | null
          provider_id?: string | null
          questions?: Json
          recipient_hash?: string
          room_id?: string
          room_name?: string
          snapshot_revision?: number
          status?: string
        }
        Relationships: [
          { foreignKeyName: "close_emails_session_fkey"; columns: ["room_id", "session_id"]; isOneToOne: false; referencedRelation: "room_sessions"; referencedColumns: ["room_id", "id"] },
          {
            foreignKeyName: "close_emails_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "room_stats"
            referencedColumns: ["room_id"]
          },
          {
            foreignKeyName: "close_emails_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      demo_room_resets: {
        Row: {
          last_reset_at: string
          reset_count: number
          room_id: string
        }
        Insert: {
          last_reset_at: string
          reset_count?: number
          room_id: string
        }
        Update: {
          last_reset_at?: string
          reset_count?: number
          room_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "demo_room_resets_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: true
            referencedRelation: "room_stats"
            referencedColumns: ["room_id"]
          },
          {
            foreignKeyName: "demo_room_resets_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: true
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      mcp_oauth_admission: {
        Row: { actor_hash: string; window_start: string; hits: number }
        Insert: { actor_hash: string; window_start: string; hits: number }
        Update: { actor_hash?: string; window_start?: string; hits?: number }
        Relationships: []
      }
      follow_tickets: {
        Row: { participant_id: string; room_id: string; ticket_hash: string; issued_at: string }
        Insert: { participant_id: string; room_id: string; ticket_hash: string; issued_at?: string }
        Update: { participant_id?: string; room_id?: string; ticket_hash?: string; issued_at?: string }
        Relationships: [{
          foreignKeyName: "follow_tickets_participant_id_room_id_fkey"
          columns: ["participant_id", "room_id"]
          isOneToOne: true
          referencedRelation: "participants"
          referencedColumns: ["id", "room_id"]
        }]
      }
      mcp_calls: {
        Row: { actor: string | null; auth: string; called_at: string; clerk_org_id: string | null; clerk_user_id: string | null; client: string | null; duration_ms: number; id: number; method: string; outcome: string; source: string; status: number; tool_name: string | null; workspace_id: string | null }
        Insert: { actor?: string | null; auth: string; called_at?: string; clerk_org_id?: string | null; clerk_user_id?: string | null; client?: string | null; duration_ms: number; id?: never; method: string; outcome: string; source: string; status: number; tool_name?: string | null; workspace_id?: string | null }
        Update: { actor?: string | null; auth?: string; called_at?: string; clerk_org_id?: string | null; clerk_user_id?: string | null; client?: string | null; duration_ms?: number; id?: never; method?: string; outcome?: string; source?: string; status?: number; tool_name?: string | null; workspace_id?: string | null }
        Relationships: []
      }
      meet_sign_ins: {
        Row: { created_at: string; expires_at: string; ip_hash: string | null; request_hash: string; user_hash: string | null }
        Insert: { created_at?: string; expires_at: string; ip_hash?: string | null; request_hash: string; user_hash?: string | null }
        Update: { created_at?: string; expires_at?: string; ip_hash?: string | null; request_hash?: string; user_hash?: string | null }
        Relationships: []
      }
      participant_bans: {
        Row: {
          banned_at: string
          banned_by: string
          expires_at: string
          token_hash: string
          workspace_id: string
        }
        Insert: {
          banned_at?: string
          banned_by: string
          expires_at: string
          token_hash: string
          workspace_id: string
        }
        Update: {
          banned_at?: string
          banned_by?: string
          expires_at?: string
          token_hash?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "participant_bans_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      participant_name_blocks: {
        Row: {
          blocked_at: string
          expires_at: string
          model: string
          token_hash: string
          workspace_id: string
        }
        Insert: {
          blocked_at: string
          expires_at: string
          model: string
          token_hash: string
          workspace_id: string
        }
        Update: {
          blocked_at?: string
          expires_at?: string
          model?: string
          token_hash?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "participant_name_blocks_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      participants: {
        Row: {
          session_id: string | null
          created_at: string
          display_name: string | null
          id: string
          last_seen_at: string
          room_id: string
          token_hash: string
        }
        Insert: {
          session_id?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          last_seen_at?: string
          room_id: string
          token_hash: string
        }
        Update: {
          session_id?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          last_seen_at?: string
          room_id?: string
          token_hash?: string
        }
        Relationships: [
          { foreignKeyName: "participants_session_fkey"; columns: ["room_id", "session_id"]; isOneToOne: false; referencedRelation: "room_sessions"; referencedColumns: ["room_id", "id"] },
          {
            foreignKeyName: "participants_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "room_stats"
            referencedColumns: ["room_id"]
          },
          {
            foreignKeyName: "participants_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      question_timers: {
        Row: { room_id: string; question_id: string; round_id: string; started_minutes: number; ends_at: string }
        Insert: { room_id: string; question_id: string; round_id?: string; started_minutes: number; ends_at: string }
        Update: Partial<Database["public"]["Tables"]["question_timers"]["Row"]>
        Relationships: [
          { foreignKeyName: "question_timers_room_id_fkey"; columns: ["room_id"]; isOneToOne: true; referencedRelation: "rooms"; referencedColumns: ["id"] },
          { foreignKeyName: "question_timers_question_id_fkey"; columns: ["question_id"]; isOneToOne: true; referencedRelation: "questions"; referencedColumns: ["id"] },
        ]
      }
      question_timer_votes: {
        Row: { room_id: string; round_id: string; participant_id: string; keep_going: boolean }
        Insert: Database["public"]["Tables"]["question_timer_votes"]["Row"]
        Update: Partial<Database["public"]["Tables"]["question_timer_votes"]["Row"]>
        Relationships: [
          { foreignKeyName: "question_timer_votes_room_id_round_id_fkey"; columns: ["room_id", "round_id"]; isOneToOne: false; referencedRelation: "question_timers"; referencedColumns: ["room_id", "round_id"] },
          { foreignKeyName: "question_timer_votes_participant_id_room_id_fkey"; columns: ["participant_id", "room_id"]; isOneToOne: true; referencedRelation: "participants"; referencedColumns: ["id", "room_id"] },
        ]
      }
      questions: {
        Row: {
          session_id: string
          ai_decided_at: string | null
          ai_dispatch_claim_id: string | null
          ai_dispatch_expires_at: string | null
          ai_model: string | null
          ai_probability: number | null
          ai_review_batch: string | null
          ai_review_finished: boolean
          ai_usage_day: string | null
          answer_body: string | null
          answered_at: string | null
          body: string
          created_at: string
          id: string
          marked_answered_at: string | null
          moderation_source: string
          moderation_undo: Json | null
          moderator_decided: boolean
          participant_id: string | null
          pinned: boolean
          request_id: string | null
          room_id: string
          status: string
          unpublished_email_reply: boolean
          vote_count: number
        }
        Insert: {
          session_id?: string
          ai_decided_at?: string | null
          ai_dispatch_claim_id?: string | null
          ai_dispatch_expires_at?: string | null
          ai_model?: string | null
          ai_probability?: number | null
          ai_review_batch?: string | null
          ai_review_finished?: boolean
          ai_usage_day?: string | null
          answer_body?: string | null
          answered_at?: string | null
          body: string
          created_at?: string
          id?: string
          marked_answered_at?: string | null
          moderation_source?: string
          moderation_undo?: Json | null
          moderator_decided?: boolean
          participant_id?: string | null
          pinned?: boolean
          request_id?: string | null
          room_id: string
          status?: string
          unpublished_email_reply?: boolean
          vote_count?: number
        }
        Update: {
          session_id?: string
          ai_decided_at?: string | null
          ai_dispatch_claim_id?: string | null
          ai_dispatch_expires_at?: string | null
          ai_model?: string | null
          ai_probability?: number | null
          ai_review_batch?: string | null
          ai_review_finished?: boolean
          ai_usage_day?: string | null
          answer_body?: string | null
          answered_at?: string | null
          body?: string
          created_at?: string
          id?: string
          marked_answered_at?: string | null
          moderation_source?: string
          moderation_undo?: Json | null
          moderator_decided?: boolean
          participant_id?: string | null
          pinned?: boolean
          request_id?: string | null
          room_id?: string
          status?: string
          unpublished_email_reply?: boolean
          vote_count?: number
        }
        Relationships: [
          { foreignKeyName: "questions_session_fkey"; columns: ["room_id", "session_id"]; isOneToOne: false; referencedRelation: "room_sessions"; referencedColumns: ["room_id", "id"] },
          {
            foreignKeyName: "questions_participant_id_fkey"
            columns: ["participant_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "room_stats"
            referencedColumns: ["room_id"]
          },
          {
            foreignKeyName: "questions_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      room_offer_daily_totals: {
        Row: { day: string; variant: string; placement: string; destination: string; count: number }
        Insert: { day: string; variant: string; placement: string; destination: string; count: number }
        Update: { day?: string; variant?: string; placement?: string; destination?: string; count?: number }
        Relationships: []
      }
      signup_source_daily_totals: {
        Row: {
          count: number
          day: string
          landing_path: string
          origin: string
          referrer_domain: string
          utm_campaign: string
          utm_medium: string
          utm_source: string
        }
        ComputedFields: never
        Insert: {
          count: number
          day: string
          landing_path: string
          origin: string
          referrer_domain: string
          utm_campaign: string
          utm_medium: string
          utm_source: string
        }
        Update: {
          count?: number
          day?: string
          landing_path?: string
          origin?: string
          referrer_domain?: string
          utm_campaign?: string
          utm_medium?: string
          utm_source?: string
        }
        Relationships: []
      }
      room_purge_floors: {
        Row: { room_id: string; previous_purge_after: string }
        Insert: { room_id: string; previous_purge_after: string }
        Update: { room_id?: string; previous_purge_after?: string }
        Relationships: [
          { foreignKeyName: "room_purge_floors_room_id_fkey"; columns: ["room_id"]; isOneToOne: true; referencedRelation: "rooms"; referencedColumns: ["id"] },
          { foreignKeyName: "room_purge_floors_room_id_fkey"; columns: ["room_id"]; isOneToOne: true; referencedRelation: "room_stats"; referencedColumns: ["room_id"] },
        ]
      }
      room_sessions: {
        Row: { id: string; room_id: string; started_at: string; ended_at: string | null; scheduled_for: string | null }
        Insert: { id?: string; room_id: string; started_at: string; ended_at?: string | null; scheduled_for?: string | null }
        Update: { id?: string; room_id?: string; started_at?: string; ended_at?: string | null; scheduled_for?: string | null }
        Relationships: [
          { foreignKeyName: "room_sessions_room_id_fkey"; columns: ["room_id"]; isOneToOne: false; referencedRelation: "rooms"; referencedColumns: ["id"] },
          { foreignKeyName: "room_sessions_room_id_fkey"; columns: ["room_id"]; isOneToOne: false; referencedRelation: "room_stats"; referencedColumns: ["room_id"] },
        ]
      }
      rooms: {
        Row: {
          current_session_id: string | null
          schedule_anchor: string | null
          schedule_open_blocked: boolean
          ai_question_allowance: number | null
          ai_review_batch: string | null
          ai_review_until: string | null
          answers_by_email: boolean
          vote_limit: number | null
          question_minutes: number | null
          api_creation_payload: Json | null
          branding_enabled: boolean
          closed_at: string | null
          code: string
          created_at: string
          description: string | null
          duplicated_from: string | null
          id: string
          moderation: string
          moderated: boolean
          name: string
          opened_at: string | null
          participant_cap: number
          prepare_creation_start: Json | null
          session_time_zone: string | null
          purge_after: string | null
          request_id: string | null
          schedule_auto_open: boolean
          schedule_carry_over: boolean
          schedule_repeat: string
          starts_at: string | null
          starts_tz: string | null
          status: string
          workspace_id: string
        }
        Insert: {
          current_session_id?: string | null
          schedule_anchor?: string | null
          schedule_open_blocked?: boolean
          ai_question_allowance?: number | null
          ai_review_batch?: string | null
          ai_review_until?: string | null
          answers_by_email?: boolean
          vote_limit?: number | null
          question_minutes?: number | null
          api_creation_payload?: Json | null
          branding_enabled?: boolean
          closed_at?: string | null
          code: string
          created_at?: string
          description?: string | null
          duplicated_from?: string | null
          id?: string
          moderation?: string
          moderated?: boolean
          name: string
          opened_at?: string | null
          participant_cap?: number
          prepare_creation_start?: Json | null
          session_time_zone?: string | null
          purge_after?: string | null
          request_id?: string | null
          schedule_auto_open?: boolean
          schedule_carry_over?: boolean
          schedule_repeat?: string
          starts_at?: string | null
          starts_tz?: string | null
          status?: string
          workspace_id: string
        }
        Update: {
          current_session_id?: string | null
          schedule_anchor?: string | null
          schedule_open_blocked?: boolean
          ai_question_allowance?: number | null
          ai_review_batch?: string | null
          ai_review_until?: string | null
          answers_by_email?: boolean
          vote_limit?: number | null
          question_minutes?: number | null
          api_creation_payload?: Json | null
          branding_enabled?: boolean
          closed_at?: string | null
          code?: string
          created_at?: string
          description?: string | null
          duplicated_from?: string | null
          id?: string
          moderation?: string
          moderated?: boolean
          name?: string
          opened_at?: string | null
          participant_cap?: number
          prepare_creation_start?: Json | null
          session_time_zone?: string | null
          purge_after?: string | null
          request_id?: string | null
          schedule_auto_open?: boolean
          schedule_carry_over?: boolean
          schedule_repeat?: string
          starts_at?: string | null
          starts_tz?: string | null
          status?: string
          workspace_id?: string
        }
        Relationships: [
          { foreignKeyName: "rooms_current_session_fkey"; columns: ["id", "current_session_id"]; isOneToOne: false; referencedRelation: "room_sessions"; referencedColumns: ["room_id", "id"] },
          {
            foreignKeyName: "rooms_duplicated_from_fkey"
            columns: ["duplicated_from"]
            isOneToOne: false
            referencedRelation: "room_stats"
            referencedColumns: ["room_id"]
          },
          {
            foreignKeyName: "rooms_duplicated_from_fkey"
            columns: ["duplicated_from"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rooms_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      survey_answers: {
        Row: {
          created_at: string
          mode: string
          option_id: string
          participant_id: string
          room_id: string
          survey_id: string
        }
        Insert: {
          created_at?: string
          mode: string
          option_id: string
          participant_id: string
          room_id: string
          survey_id: string
        }
        Update: {
          created_at?: string
          mode?: string
          option_id?: string
          participant_id?: string
          room_id?: string
          survey_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "survey_answers_option_survey_fkey"
            columns: ["option_id", "survey_id"]
            isOneToOne: false
            referencedRelation: "survey_options"
            referencedColumns: ["id", "survey_id"]
          },
          {
            foreignKeyName: "survey_answers_participant_room_fkey"
            columns: ["participant_id", "room_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id", "room_id"]
          },
          {
            foreignKeyName: "survey_answers_survey_mode_fkey"
            columns: ["survey_id", "mode"]
            isOneToOne: false
            referencedRelation: "surveys"
            referencedColumns: ["id", "mode"]
          },
          {
            foreignKeyName: "survey_answers_survey_room_fkey"
            columns: ["survey_id", "room_id"]
            isOneToOne: false
            referencedRelation: "surveys"
            referencedColumns: ["id", "room_id"]
          },
        ]
      }
      survey_options: {
        Row: {
          id: string
          label: string
          position: number
          score: number | null
          survey_id: string
        }
        Insert: {
          id?: string
          label: string
          position: number
          score?: number | null
          survey_id: string
        }
        Update: {
          id?: string
          label?: string
          position?: number
          score?: number | null
          survey_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "survey_options_survey_id_fkey"
            columns: ["survey_id"]
            isOneToOne: false
            referencedRelation: "surveys"
            referencedColumns: ["id"]
          },
        ]
      }
      survey_text_answers: {
        Row: {
          body: string
          created_at: string
          kind: string
          participant_id: string
          room_id: string
          status: string
          survey_id: string
        }
        Insert: {
          body: string
          created_at?: string
          kind?: string
          participant_id: string
          room_id: string
          status?: string
          survey_id: string
        }
        Update: {
          body?: string
          created_at?: string
          kind?: string
          participant_id?: string
          room_id?: string
          status?: string
          survey_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "survey_text_answers_participant_room_fkey"
            columns: ["participant_id", "room_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id", "room_id"]
          },
          {
            foreignKeyName: "survey_text_answers_survey_room_kind_fkey"
            columns: ["survey_id", "room_id", "kind"]
            isOneToOne: false
            referencedRelation: "surveys"
            referencedColumns: ["id", "room_id", "kind"]
          },
        ]
      }
      surveys: {
        Row: {
          session_id: string | null
          closed_at: string | null
          correct_option_id: string | null
          created_at: string
          id: string
          kind: string
          launched_at: string | null
          mode: string | null
          position: number
          question: string
          rating_max_label: string | null
          rating_min_label: string | null
          request_id: string | null
          results_public: boolean
          room_id: string
          status: string
        }
        Insert: {
          session_id?: string | null
          closed_at?: string | null
          correct_option_id?: string | null
          created_at?: string
          id?: string
          kind?: string
          launched_at?: string | null
          mode?: string | null
          position: number
          question: string
          rating_max_label?: string | null
          rating_min_label?: string | null
          request_id?: string | null
          results_public?: boolean
          room_id: string
          status?: string
        }
        Update: {
          session_id?: string | null
          closed_at?: string | null
          correct_option_id?: string | null
          created_at?: string
          id?: string
          kind?: string
          launched_at?: string | null
          mode?: string | null
          position?: number
          question?: string
          rating_max_label?: string | null
          rating_min_label?: string | null
          request_id?: string | null
          results_public?: boolean
          room_id?: string
          status?: string
        }
        Relationships: [
          { foreignKeyName: "surveys_session_fkey"; columns: ["room_id", "session_id"]; isOneToOne: false; referencedRelation: "room_sessions"; referencedColumns: ["room_id", "id"] },
          {
            foreignKeyName: "surveys_correct_option_fkey"
            columns: ["correct_option_id", "id"]
            isOneToOne: false
            referencedRelation: "survey_options"
            referencedColumns: ["id", "survey_id"]
          },
          {
            foreignKeyName: "surveys_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "room_stats"
            referencedColumns: ["room_id"]
          },
          {
            foreignKeyName: "surveys_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      votes: {
        Row: {
          created_at: string
          participant_id: string
          question_id: string
        }
        Insert: {
          created_at?: string
          participant_id: string
          question_id: string
        }
        Update: {
          created_at?: string
          participant_id?: string
          question_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "votes_participant_id_fkey"
            columns: ["participant_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "votes_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_logos: {
        Row: {
          bytes: string
          content_type: string
          key: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          bytes: string
          content_type: string
          key?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          bytes?: string
          content_type?: string
          key?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_logos_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_brand: {
        Row: {
          banner_dismissed_at: string | null
          color: string | null
          saved_at: string | null
          scheme: string
          workspace_id: string
        }
        Insert: {
          banner_dismissed_at?: string | null
          color?: string | null
          saved_at?: string | null
          scheme?: string
          workspace_id: string
        }
        Update: {
          banner_dismissed_at?: string | null
          color?: string | null
          saved_at?: string | null
          scheme?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_brand_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          clerk_org_id: string | null
          clerk_user_id: string | null
          created_at: string
          creation_origin: string | null
          id: string
          kind: string
          last_answers_by_email: boolean | null
          zoom_user_hash: string | null
        }
        Insert: {
          clerk_org_id?: string | null
          clerk_user_id?: string | null
          created_at?: string
          creation_origin?: string | null
          id?: string
          kind: string
          last_answers_by_email?: boolean | null
          zoom_user_hash?: string | null
        }
        Update: {
          clerk_org_id?: string | null
          clerk_user_id?: string | null
          created_at?: string
          creation_origin?: string | null
          id?: string
          kind?: string
          last_answers_by_email?: boolean | null
          zoom_user_hash?: string | null
        }
        Relationships: []
      }
      zoom_start_usage: {
        Row: { request_id: string; workspace_id: string | null; day: string; user_day_hash: string; ip_day_hash: string; created_at: string }
        Insert: { request_id: string; workspace_id?: string | null; day: string; user_day_hash: string; ip_day_hash: string; created_at?: string }
        Update: { request_id?: string; workspace_id?: string | null; day?: string; user_day_hash?: string; ip_day_hash?: string; created_at?: string }
        Relationships: [{ foreignKeyName: "zoom_start_usage_workspace_id_fkey"; columns: ["workspace_id"]; isOneToOne: false; referencedRelation: "workspaces"; referencedColumns: ["id"] }]
      }
      zoom_keep_tickets: {
        Row: { token_hash: string; workspace_id: string; created_at: string; expires_at: string }
        Insert: { token_hash: string; workspace_id: string; created_at?: string; expires_at: string }
        Update: { token_hash?: string; workspace_id?: string; created_at?: string; expires_at?: string }
        Relationships: [{ foreignKeyName: "zoom_keep_tickets_workspace_id_fkey"; columns: ["workspace_id"]; isOneToOne: true; referencedRelation: "workspaces"; referencedColumns: ["id"] }]
      }
      zoom_host_handoffs: {
        Row: { token_hash: string; workspace_id: string; created_at: string; expires_at: string }
        Insert: { token_hash: string; workspace_id: string; created_at?: string; expires_at: string }
        Update: { token_hash?: string; workspace_id?: string; created_at?: string; expires_at?: string }
        Relationships: [{ foreignKeyName: "zoom_host_handoffs_workspace_id_fkey"; columns: ["workspace_id"]; isOneToOne: true; referencedRelation: "workspaces"; referencedColumns: ["id"] }]
      }
      job_runs: {
        Row: { job: string; result: Json | null; slot: string }
        Insert: { job: string; result?: Json | null; slot: string }
        Update: { job?: string; result?: Json | null; slot?: string }
        Relationships: []
      }
    }
    Views: {
      email_waiting_questions: {
        Row: { room_id: string | null; question_id: string | null; clerk_user_id: string | null }
        Relationships: []
      }
      room_stats: {
        Row: {
          session_answered_count: number | null
          session_joined_total: number | null
          session_question_count: number | null
          session_waiting_count: number | null
          answered_count: number | null
          here_now: number | null
          room_here_now: number | null
          joined_total: number | null
          question_count: number | null
          room_id: string | null
          waiting_count: number | null
        }
        Insert: {
          session_answered_count?: never
          session_joined_total?: never
          session_question_count?: never
          session_waiting_count?: never
          answered_count?: never
          here_now?: never
          room_here_now?: never
          joined_total?: never
          question_count?: never
          room_id?: string | null
          waiting_count?: never
        }
        Update: {
          session_answered_count?: never
          session_joined_total?: never
          session_question_count?: never
          session_waiting_count?: never
          answered_count?: never
          here_now?: never
          room_here_now?: never
          joined_total?: never
          question_count?: never
          room_id?: string | null
          waiting_count?: never
        }
        Relationships: []
      }
    }
    Functions: {
      next_room_occurrence: {
        Args: { p_starts_at: string; p_zone: string | null; p_anchor: string | null; p_repeat: string; p_now: string }
        Returns: string | null
      }
      start_room_session: {
        Args: { p_room_id: string; p_previous: string | null; p_started_at: string; p_scheduled_for: string | null; p_ended_at: string | null }
        Returns: string
      }
      open_due_room: {
        Args: { p_workspace_id: string; p_room_id: string; p_expected_start: string; p_demo_code: string;
          p_participant_cap: number; p_branding: boolean; p_ai_allowance: number }
        Returns: Database["public"]["Tables"]["rooms"]["Row"]
        SetofOptions: { from: "*"; to: "rooms"; isOneToOne: true; isSetofReturn: false }
      }
      open_due_room_with_saved_caps: {
        Args: { p_workspace_id: string; p_room_id: string; p_expected_start: string; p_demo_code: string;
          p_free_participant_cap: number; p_free_ai_allowance: number }
        Returns: Database["public"]["Tables"]["rooms"]["Row"]
        SetofOptions: { from: "*"; to: "rooms"; isOneToOne: true; isSetofReturn: false }
      }
      open_due_workspace_rooms: {
        Args: { p_workspace_id: string; p_demo_code: string; p_participant_cap: number;
          p_branding: boolean; p_ai_allowance: number }
        Returns: undefined
      }
      earlier_question_page: {
        Args: { p_code: string; p_workspace_id?: string; p_moderator?: boolean; p_token_hash?: string;
          p_after?: Json; p_limit?: number }
        Returns: Json
      }
      active_rooms: {
        Args: { p_workspace_id: string }
        Returns: { code: string; name: string; is_open: boolean; opens_at: string | null; zone: string | null }[]
      }
      open_using_reservation: {
        Args: {
          p_workspace_id: string; p_release_code: string; p_expected_start: string; p_expected_zone: string
          p_demo_code: string; p_open_limit: number; p_participant_cap: number; p_branding: boolean
          p_room_id?: string; p_code?: string; p_name?: string; p_moderation?: string; p_request_id?: string
          p_ai_allowance?: number; p_answers_by_email?: boolean
          p_vote_limit?: number; p_question_minutes?: number
        }
        Returns: { opened_code: string; opened_name: string; released_code: string | null; released_name: string | null;
          deletion_at: string | null; release_zone: string | null }[]
      }
      require_room_slot: { Args: { p_workspace_id: string; p_limit: number }; Returns: undefined }
      organization_room_deadline: {
        Args: { p_closed_at: string; p_starts_at: string; p_auto_open: boolean; p_previous: string }
        Returns: string
      }
      change_presenter_status: {
        Args: { p_question_id: string; p_room_id: string; p_from: string[]; p_to: string }
        Returns: undefined
      }
      close_member_room: {
        Args: { p_workspace_id: string; p_room_id: string; p_recipient_hash: string }
        Returns: { did_close: boolean; receipt: Database["public"]["Tables"]["close_emails"]["Row"] }[]
      }
      claim_closing_notice: {
        Args: { p_workspace_id: string; p_room_id: string; p_closed_at: string; p_recipient_hash: string; p_demo_code?: string }
        Returns: Json
      }
      answer_lease_cutoff: {
        Args: { p_now: string }
        Returns: string
      }
      outstanding_answer_questions: {
        Args: { p_workspace_id: string; p_room_id: string; p_now: string }
        Returns: { question_id: string; clerk_user_id: string; ready: boolean }[]
      }
      ready_answer_questions: {
        Args: { p_workspace_id: string; p_room_id: string; p_now: string }
        Returns: { question_id: string; clerk_user_id: string }[]
      }
      preview_answer_send: {
        Args: { p_workspace_id: string; p_room_id: string; p_demo_code?: string }
        Returns: Json
      }
      reserve_answer_mail: {
        Args: { p_workspace_id: string; p_day: string; p_count: number; p_workspace_limit?: number; p_global_limit?: number }
        Returns: undefined
      }
      prepare_answer_send: {
        Args: { p_workspace_id: string; p_room_id: string; p_reserve: boolean; p_demo_code?: string }
        Returns: Json
      }
      finish_answer_send: {
        Args: { p_room_id: string; p_send_id: string; p_result: string; p_message_id?: string; p_missing_account?: string }
        Returns: boolean
      }
      api_close_survey: {
        Args: { p_workspace_id: string; p_room_id: string; p_survey_id: string; p_public?: boolean }
        Returns: Database["public"]["Tables"]["surveys"]["Row"]
      }
      api_moderate_question: {
        Args: { p_workspace_id: string; p_room_id: string; p_question_id: string; p_action: string }
        Returns: Database["public"]["Tables"]["questions"]["Row"]
      }
      api_answer_question: {
        Args: { p_workspace_id: string; p_room_id: string; p_question_id: string; p_answer?: string }
        Returns: Database["public"]["Tables"]["questions"]["Row"]
      }
      api_open_room: {
        Args: { p_workspace_id: string; p_room_id: string; p_open_limit: number; p_participant_cap: number; p_branding: boolean }
        Returns: Database["public"]["Tables"]["rooms"]["Row"]
      }
      api_create_room: {
        Args: {
          p_workspace_id: string; p_code: string; p_name: string; p_description?: string;
          p_moderation: string; p_open: boolean; p_open_limit: number; p_prepared_limit: number;
          p_participant_cap: number; p_branding: boolean; p_ai_allowance: number; p_request_id: string;
        }
        Returns: Database["public"]["Tables"]["rooms"]["Row"]
      }
      api_create_survey: {
        Args: {
          p_workspace_id: string; p_room_id: string; p_question: string; p_mode: string;
          p_results_public: boolean; p_options: string[]; p_request_id: string; p_launch: boolean;
          p_kind?: string; p_scores?: number[]; p_correct_position?: number;
          p_rating_min_label?: string; p_rating_max_label?: string;
        }
        Returns: Database["public"]["Tables"]["surveys"]["Row"]
      }
      start_zoom_room: {
        Args: { p_user_hash: string; p_user_day_hash: string; p_ip_day_hash: string; p_day: string; p_code: string; p_local_time: string; p_request_id: string; p_confirm_room_id?: string }
        Returns: Json
      }
      start_zoom_room_with_origin: {
        Args: { p_user_hash: string; p_user_day_hash: string; p_ip_day_hash: string; p_day: string; p_code: string; p_local_time: string; p_request_id: string; p_creation_origin: string; p_confirm_room_id?: string }
        Returns: Json
      }
      consume_mcp_oauth_admission: { Args: { p_actor_hash: string }; Returns: number }
      prune_mcp_oauth_admission: { Args: { p_now: string; p_actor_hash?: string }; Returns: number }
      close_zoom_room: { Args: { p_user_hash: string; p_room_id: string }; Returns: Database["public"]["Tables"]["rooms"]["Row"] }
      zoom_host_panel: { Args: { p_user_hash: string; p_code?: string }; Returns: Json }
      moderate_zoom_question: { Args: { p_user_hash: string; p_room_id: string; p_question_id: string; p_approve: boolean }; Returns: Database["public"]["Tables"]["questions"]["Row"] }
      issue_zoom_keep_ticket: { Args: { p_user_hash: string; p_room_id: string; p_ticket_hash: string }; Returns: Database["public"]["Tables"]["zoom_keep_tickets"]["Row"] }
      issue_zoom_host_handoff: { Args: { p_user_hash: string; p_ticket_hash: string }; Returns: Database["public"]["Tables"]["zoom_host_handoffs"]["Row"] }
      redeem_zoom_host_handoff: { Args: { p_ticket_hash: string }; Returns: Json }
      keep_zoom_rooms: { Args: { p_ticket_hash: string; p_workspace_id: string; p_open_limit: number }; Returns: Json }
      expire_zoom_rooms: { Args: { p_workspace_id?: string }; Returns: Json }
      run_zoom_expiry: { Args: Record<string, never>; Returns: Json }
      purge_expired_organization_rooms: { Args: { p_limit: number; p_workspace_id?: string }; Returns: Json }
      organization_purge_preview: { Args: { p_workspace_id?: string }; Returns: Json }
      cleanup_job_health: {
        Args: never
        Returns: { zoom_expiry_slot: string; organization_purge_overdue: boolean }[]
      }
      scrub_unsent_close_email: { Args: { p_room_id: string }; Returns: undefined }
      run_organization_purge: { Args: Record<string, never>; Returns: Json }
      log_mcp_call: { Args: { p_source: string; p_auth: string; p_method: string; p_status: number; p_outcome: string; p_duration_ms: number; p_tool_name?: string; p_workspace_id?: string; p_actor?: string; p_clerk_user_id?: string; p_clerk_org_id?: string; p_client?: string; p_owner_hash?: string }; Returns: undefined }
      answer_survey: {
        Args: {
          p_option_ids: string[]
          p_participant_id: string
          p_survey_id: string
        }
        Returns: undefined
      }
      answer_word_cloud: {
        Args: { p_participant_id: string; p_survey_id: string; p_text: string }
        Returns: undefined
      }
      ask_question: {
        Args: {
          p_ai_allowance?: number
          p_body: string
          p_participant_id: string
          p_request_id?: string
          p_room_id: string
        }
        Returns: Database["public"]["Tables"]["questions"]["Row"]
        SetofOptions: {
          from: "*"
          to: "questions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      claim_ai_moderation: {
        Args: { p_question_id: string; p_room_id: string; p_skip_provider?: boolean }
        // The SQL function returns a null claim ID when it does not authorize dispatch.
        Returns: { claim_id: string | null; status: string }[]
      }
      complete_ai_moderation: {
        Args: {
          p_model?: string
          p_probability?: number
          p_question_id: string
          p_room_id: string
          p_status: string
        }
        Returns: Database["public"]["Tables"]["questions"]["Row"]
        SetofOptions: { from: "*"; to: "questions"; isOneToOne: true; isSetofReturn: false }
      }
      finish_ai_moderation_claim: {
        Args: {
          p_claim_id: string
          p_model?: string
          p_probability?: number
          p_question_id: string
          p_room_id: string
          p_status?: string
        }
        Returns: Database["public"]["Tables"]["questions"]["Row"]
        SetofOptions: { from: "*"; to: "questions"; isOneToOne: true; isSetofReturn: false }
      }
      ban_participant: {
        Args: {
          p_banned_by: string
          p_participant_id: string
          p_room_id: string
        }
        Returns: string
      }
      cast_vote: {
        Args: { p_participant_id: string; p_question_id: string }
        Returns: number
      }
      claim_close_email: {
        Args: {
          p_email_id: string
          p_payload_hash: string
          p_recipient_hash: string
          p_snapshot_revision?: number
        }
        Returns: Database["public"]["Tables"]["close_emails"]["Row"]
        SetofOptions: {
          from: "*"
          to: "close_emails"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      close_room: {
        Args: { p_recipient_hash: string; p_room_id: string }
        Returns: Database["public"]["Tables"]["close_emails"]["Row"]
        SetofOptions: {
          from: "*"
          to: "close_emails"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      close_survey: {
        Args: { p_room_id: string; p_survey_id: string }
        Returns: Database["public"]["Tables"]["surveys"]["Row"]
        SetofOptions: {
          from: "*"
          to: "surveys"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      consume_action_limit: {
        Args: {
          p_actor_hash: string
          p_limit: number
          p_surface: string
          p_workspace_id: string
        }
        Returns: number
      }
      create_survey: {
        Args: {
          p_correct_position?: number
          p_kind?: string
          p_mode: string
          p_options: string[]
          p_question: string
          p_rating_max_label?: string
          p_rating_min_label?: string
          p_request_id?: string
          p_results_public: boolean
          p_room_id: string
          p_scores?: number[]
        }
        Returns: Database["public"]["Tables"]["surveys"]["Row"]
        SetofOptions: {
          from: "*"
          to: "surveys"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      delete_ai_rejected_questions: {
        Args: { p_workspace_id: string; p_room_id: string }
        Returns: number
      }
      delete_clerk_data: {
        Args: { p_clerk_org_id?: string; p_clerk_user_id?: string; p_demo_code?: string }
        Returns: string
      }
      delete_prepared_room: { Args: { p_room_id: string }; Returns: undefined }
      delete_question: {
        Args: { p_workspace_id: string; p_room_id: string; p_question_id: string }
        Returns: number
      }
      move_question_to_current_session: {
        Args: { p_workspace_id: string; p_room_id: string; p_question_id: string }
        Returns: undefined
      }
      delete_survey: {
        Args: { p_room_id: string; p_survey_id: string }
        Returns: undefined
      }
      dismiss_brand_banner: {
        Args: { p_workspace_id: string }
        Returns: undefined
      }
      duplicate_room_with_cap: {
        Args: Database["public"]["Functions"]["duplicate_room"]["Args"] & { p_participant_cap: number }
        Returns: Database["public"]["Tables"]["rooms"]["Row"]
        SetofOptions: { from: "*"; to: "rooms"; isOneToOne: true; isSetofReturn: false }
      }
      duplicate_room: {
        Args: {
          p_ai_allowance?: number
          p_branding?: boolean
          p_code: string
          p_prepared_limit: number
          p_request_id: string
          p_source_room_id: string
          p_workspace_id: string
        }
        Returns: Database["public"]["Tables"]["rooms"]["Row"]
        SetofOptions: {
          from: "*"
          to: "rooms"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      hide_survey_text: {
        Args: {
          p_participant_id: string
          p_room_id: string
          p_survey_id: string
        }
        Returns: undefined
      }
      count_room_offer: {
        Args: { p_variant: string; p_placement: string; p_destination: string }
        Returns: undefined
      }
      create_organization_workspace: {
        Args: {
          p_landing_path: string
          p_org_id: string
          p_origin: string
          p_referrer_domain: string
          p_utm_campaign: string
          p_utm_medium: string
          p_utm_source: string
        }
        Returns: {
          clerk_org_id: string | null
          clerk_user_id: string | null
          created_at: string
          creation_origin: string | null
          id: string
          kind: string
          last_answers_by_email: boolean | null
          zoom_user_hash: string | null
        }
        SetofOptions: {
          from: "*"
          to: "workspaces"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      join_room_with_offer: {
        Args: { p_room_id: string; p_token_hash: string; p_variant: string }
        Returns: Database["public"]["Tables"]["participants"]["Row"]
      }
      join_room: {
        Args: { p_room_id: string; p_token_hash: string }
        Returns: Database["public"]["Tables"]["participants"]["Row"]
        SetofOptions: {
          from: "*"
          to: "participants"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      launch_survey: {
        Args: { p_room_id: string; p_survey_id: string }
        Returns: Database["public"]["Tables"]["surveys"]["Row"]
        SetofOptions: {
          from: "*"
          to: "surveys"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      lock_participant: {
        Args: { p_participant_id: string; p_room_id: string }
        Returns: Database["public"]["Tables"]["participants"]["Row"]
        SetofOptions: {
          from: "*"
          to: "participants"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      normalize_survey_text: { Args: { p_text: string }; Returns: string }
      open_prepared_room: {
        Args: {
          p_branding?: boolean
          p_open_limit: number
          p_participant_cap: number
          p_room_id: string
        }
        Returns: Database["public"]["Tables"]["rooms"]["Row"]
        SetofOptions: {
          from: "*"
          to: "rooms"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      open_room: {
        Args: {
          p_ai_allowance?: number
          p_answers_by_email?: boolean
          p_vote_limit?: number
          p_question_minutes?: number
          p_branding?: boolean
          p_code: string
          p_moderated: boolean
          p_moderation?: string
          p_name: string
          p_open_limit: number
          p_participant_cap: number
          p_request_id?: string
          p_workspace_id: string
        }
        Returns: Database["public"]["Tables"]["rooms"]["Row"]
        SetofOptions: {
          from: "*"
          to: "rooms"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      prepare_room_with_cap: {
        Args: Database["public"]["Functions"]["prepare_room"]["Args"] & { p_participant_cap: number }
        Returns: Database["public"]["Tables"]["rooms"]["Row"]
        SetofOptions: { from: "*"; to: "rooms"; isOneToOne: true; isSetofReturn: false }
      }
      prepare_room: {
        Args: {
          p_active_limit?: number
          p_ai_allowance?: number
          p_answers_by_email?: boolean
          p_vote_limit?: number
          p_question_minutes?: number
          p_branding?: boolean
          p_code: string
          p_moderated: boolean
          p_moderation?: string
          p_name: string
          p_prepared_limit?: number
          p_request_id?: string
          p_starts_at?: string
          p_starts_tz?: string
          p_workspace_id: string
        }
        Returns: Database["public"]["Tables"]["rooms"]["Row"]
        SetofOptions: {
          from: "*"
          to: "rooms"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      participant_name_block_expiry: {
        Args: { p_token_hash: string; p_workspace_id: string }
        Returns: string | null
      }
      participant_room_feed: {
        Args: { p_after?: Json; p_code: string; p_sort?: string; p_token_hash?: string; p_view?: string }
        Returns: Json
      }
      participant_session_votes: {
        Args: { p_room_id: string; p_participant_id: string }
        Returns: { voted: string[]; open_vote_count: number }[]
      }
      participant_waiting_state: {
        Args: { p_code: string; p_token_hash: string }
        Returns: Json
      }
      prune_action_limits: { Args: { p_now: string; p_workspace_id?: string }; Returns: number }
      public_room_snapshot: {
        Args: {
          p_after?: Json
          p_code: string
          p_limit?: number
          p_sort?: string
          p_token_hash?: string
          p_view?: string
        }
        Returns: Json
      }
      shared_room_feed: { Args: { p_code: string }; Returns: Json }
      change_console_question: {
        Args: { p_workspace_id: string; p_room_id: string; p_question_id: string; p_decision: string }
        Returns: Json
      }
      undo_console_question: {
        Args: { p_workspace_id: string; p_room_id: string; p_question_id: string; p_token: string }
        Returns: string | null
      }
      console_question_page: {
        Args: { p_room_id: string; p_sort: string; p_view: string; p_after?: Json }
        Returns: Json
      }
      console_moderation_confirmation: {
        Args: { p_workspace_id: string; p_room_id: string }
        Returns: Json
      }
      set_console_moderation: {
        Args: { p_workspace_id: string; p_room_id: string; p_moderation: string; p_pending_token: string; p_ai_allowance?: number }
        Returns: Json
      }
      room_ai_review_progress: { Args: { p_room_id: string }; Returns: Json }
      claim_question_moderation: {
        Args: { p_room_id: string; p_question_id: string; p_skip_provider: boolean; p_review_batch: string | null }
        Returns: { claim_id: string; status: string }[]
      }
      claim_waiting_question: {
        Args: { p_workspace_id: string; p_room_id: string; p_question_id: string; p_batch: string; p_skip_provider: boolean }
        Returns: Json
      }
      finish_waiting_question: {
        Args: { p_workspace_id: string; p_room_id: string; p_question_id: string; p_batch: string; p_claim_id: string;
          p_status?: string; p_model?: string; p_probability?: number }
        Returns: boolean
      }
      change_question_timer: {
        Args: { p_workspace_id: string; p_room_id: string; p_session_id: string; p_question_id: string;
          p_action: string; p_round_id?: string; p_minutes?: number }
        Returns: Json
      }
      question_timer_state: { Args: { p_room_id: string }; Returns: Json }
      set_question_timer_vote: {
        Args: { p_room_id: string; p_question_id: string; p_round_id: string; p_participant_id: string; p_keep_going: boolean }
        Returns: undefined
      }
      question_feed: {
        Args: {
          p_after?: Json
          p_limit?: number
          p_moderator?: boolean
          p_participant_id?: string
          p_room_id: string
          p_sort?: string
          p_view?: string
        }
        Returns: Json
      }
      release_ai_moderation: {
        Args: { p_question_id: string; p_room_id: string }
        Returns: Database["public"]["Tables"]["questions"]["Row"]
        SetofOptions: { from: "*"; to: "questions"; isOneToOne: true; isSetofReturn: false }
      }
      reopen_room: {
        Args: {
          p_branding?: boolean
          p_open_limit: number
          p_participant_cap?: number
          p_room_id: string
        }
        Returns: Database["public"]["Tables"]["rooms"]["Row"]
        SetofOptions: {
          from: "*"
          to: "rooms"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      reserve_ai_dispatch: {
        Args: { p_day: string; p_kind: string }
        Returns: boolean
      }
      reserve_name_screening: {
        Args: { p_participant_id: string; p_room_id: string; p_workspace_id: string }
        Returns: string
      }
      reset_demo_room: {
        Args: { p_code: string; p_demo_code: string }
        Returns: boolean
      }
      room_moderation_state: { Args: { p_room_id: string }; Returns: Json }
      room_report: { Args: { p_room_id: string }; Returns: Json }
      room_session_report: { Args: { p_workspace_id: string; p_room_id: string }; Returns: Json }
      room_surveys: { Args: { p_room_id: string }; Returns: Json }
      room_surveys_for_session: { Args: { p_room_id: string; p_session_id: string | null }; Returns: Json }
      save_question_answer: {
        Args: {
          p_answer: string | null
          p_mark_answered?: boolean
          p_question_id: string
          p_room_id: string
        }
        Returns: Database["public"]["Tables"]["questions"]["Row"]
        SetofOptions: {
          from: "*"
          to: "questions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_workspace_brand: {
        Args: {
          p_branding: boolean
          p_color: string | null
          p_demo_code?: string
          p_scheme: string
          p_workspace_id: string
        }
        Returns: Json
      }
      sanction_participant_name: {
        Args: { p_model: string; p_participant_id: string; p_room_id: string }
        Returns: string
      }
      schema_catalog: { Args: never; Returns: Json }
      set_participant_name: {
        Args: { p_name: string; p_participant_id: string; p_room_id: string }
        Returns: undefined
      }
      set_question_pinned: {
        Args: { p_pinned: boolean; p_question_id: string; p_room_id: string }
        Returns: Database["public"]["Tables"]["questions"]["Row"]
        SetofOptions: {
          from: "*"
          to: "questions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_question_status: {
        Args: {
          p_from: string[]
          p_question_id: string
          p_room_id: string
          p_to: string
        }
        Returns: Database["public"]["Tables"]["questions"]["Row"]
        SetofOptions: {
          from: "*"
          to: "questions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      ban_question_author: {
        Args: { p_room_id: string; p_question_id: string; p_participant_id: string; p_banned_by: string }
        Returns: string
      }
      save_room_schedule: {
        Args: Database["public"]["Functions"]["set_room_schedule"]["Args"] & { p_expected: Json }
        Returns: Database["public"]["Tables"]["rooms"]["Row"]
      }
      set_room_schedule: {
        Args: {
          p_active_limit?: number
          p_workspace_id: string
          p_room_id: string
          p_demo_code: string
          p_starts_at?: string
          p_starts_tz?: string
          p_repeat?: string
          p_auto_open?: boolean
          p_carry_over?: boolean
        }
        Returns: Database["public"]["Tables"]["rooms"]["Row"]
        SetofOptions: {
          from: "*"
          to: "rooms"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_room_discussion_setting: {
        Args: { p_workspace_id: string; p_room_id: string; p_setting: string; p_value: number | null; p_demo_code?: string }
        Returns: undefined
      }
      set_room_answers_by_email: {
        Args: { p_workspace_id: string; p_room_id: string; p_answers_by_email: boolean; p_demo_code?: string }
        Returns: boolean
      }
      follow_eligible: {
        Args: { p_room_id: string; p_participant_id: string; p_allow_closed: boolean; p_demo_code: string }
        Returns: boolean
      }
      my_follow_state: {
        Args: { p_room_id: string; p_token_hash: string; p_enabled: boolean; p_demo_code?: string }
        Returns: string
      }
      issue_follow_ticket: {
        Args: { p_room_id: string; p_token_hash: string; p_ticket_hash: string; p_enabled: boolean; p_demo_code?: string }
        Returns: boolean
      }
      review_follow_ticket: {
        Args: { p_ticket_hash: string; p_enabled: boolean; p_demo_code?: string }
        Returns: Json
      }
      confirm_follow: {
        Args: { p_ticket_hash: string; p_room_code: string; p_clerk_user_id: string; p_enabled: boolean; p_demo_code?: string }
        Returns: Json
      }
      bind_answer_stop: {
        Args: { p_room_id: string; p_send_id: string; p_group_id: string; p_stop_hash: string; p_count: number }
        Returns: boolean
      }
      stop_account_follows: { Args: { p_clerk_user_id?: string; p_stop_hash?: string }; Returns: boolean }
      stop_answer_mail: { Args: { p_stop_hash: string }; Returns: boolean }
      stop_follow: { Args: { p_room_id: string; p_token_hash: string }; Returns: boolean }
      prune_follow_tickets: { Args: { p_now: string; p_room_id?: string }; Returns: number }
      set_room_moderation: {
        Args: {
          p_ai_allowance?: number
          p_moderated: boolean
          p_moderation?: string
          p_pending_token: string
          p_room_id: string
        }
        Returns: Json
      }
      set_survey_results_public: {
        Args: { p_public: boolean; p_room_id: string; p_survey_id: string }
        Returns: Database["public"]["Tables"]["surveys"]["Row"]
        SetofOptions: {
          from: "*"
          to: "surveys"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_vote: {
        Args: {
          p_participant_id: string
          p_question_id: string
          p_voted: boolean
        }
        Returns: {
          voted: boolean
          votes: number
        }[]
      }
      survey_results: {
        Args: { p_room_id: string; p_survey_id: string }
        Returns: Json
      }
      toggle_vote: {
        Args: { p_participant_id: string; p_question_id: string }
        Returns: {
          voted: boolean
          votes: number
        }[]
      }
      update_prepared_room: {
        Args: {
          p_name: string
          p_room_id: string
          p_starts_at?: string
          p_starts_tz?: string
        }
        Returns: Database["public"]["Tables"]["rooms"]["Row"]
        SetofOptions: {
          from: "*"
          to: "rooms"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_room_name: {
        Args: { p_name: string; p_room_id: string }
        Returns: Database["public"]["Tables"]["rooms"]["Row"]
        SetofOptions: {
          from: "*"
          to: "rooms"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      undo_presenter_question: {
        Args: {
          p_action: string
          p_question_id: string
          p_room_id: string
          p_was_pinned: boolean
          p_workspace_id: string
        }
        Returns: boolean
      }
      update_survey: {
        Args: {
          p_correct_position?: number
          p_kind?: string
          p_mode: string
          p_options: string[]
          p_question: string
          p_rating_max_label?: string
          p_rating_min_label?: string
          p_results_public: boolean
          p_room_id: string
          p_scores?: number[]
          p_survey_id: string
        }
        Returns: Database["public"]["Tables"]["surveys"]["Row"]
        SetofOptions: {
          from: "*"
          to: "surveys"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
