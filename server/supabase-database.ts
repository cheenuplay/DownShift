import { type Json } from './supabase-json.js';

type Table<Row, Insert, Update> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

type SeedRow = {
  id: number;
  seed: string;
  ip_v4: string | null;
  created_at: string;
};

type HeartbeatRow = {
  client_id: string;
  ip_v4: string | null;
  seed: string | null;
  first_seen: string;
  last_seen: string;
};

type BanRow = {
  id: number;
  ip_v4: string;
  reason: string | null;
  banned_at: string;
  expires_at: string | null;
  lifted_at: string | null;
};

type RateLimitRow = {
  key: string;
  window_start: string;
  hits: number;
};

type FeedbackRow = {
  id: number;
  kind: string;
  message: string;
  ip_v4: string | null;
  client_id: string | null;
  vehicle_id: string | null;
  map_code: string | null;
  tags: string[];
  status: string;
  created_at: string;
};

type NotificationRow = {
  id: number;
  title: string;
  message: string;
  level: string;
  cta_label: string | null;
  cta_url: string | null;
  active: boolean;
  expires_at: string | null;
  created_at: string;
};

export interface SupabaseDatabase {
  public: {
    Tables: {
      seed_log: Table<
        SeedRow,
        { id?: number; seed: string; ip_v4?: string | null; created_at?: string },
        { id?: number; seed?: string; ip_v4?: string | null; created_at?: string }
      >;
      heartbeat: Table<
        HeartbeatRow,
        {
          client_id: string;
          ip_v4?: string | null;
          seed?: string | null;
          first_seen?: string;
          last_seen?: string;
        },
        {
          client_id?: string;
          ip_v4?: string | null;
          seed?: string | null;
          first_seen?: string;
          last_seen?: string;
        }
      >;
      banned_ips: Table<
        BanRow,
        {
          id?: number;
          ip_v4: string;
          reason?: string | null;
          banned_at?: string;
          expires_at?: string | null;
          lifted_at?: string | null;
        },
        {
          id?: number;
          ip_v4?: string;
          reason?: string | null;
          banned_at?: string;
          expires_at?: string | null;
          lifted_at?: string | null;
        }
      >;
      rate_limits: Table<
        RateLimitRow,
        { key: string; window_start?: string; hits?: number },
        { key?: string; window_start?: string; hits?: number }
      >;
      feedback: Table<
        FeedbackRow,
        {
          id?: number;
          kind: string;
          message: string;
          ip_v4?: string | null;
          client_id?: string | null;
          vehicle_id?: string | null;
          map_code?: string | null;
          tags?: string[];
          status?: string;
          created_at?: string;
        },
        {
          id?: number;
          kind?: string;
          message?: string;
          ip_v4?: string | null;
          client_id?: string | null;
          vehicle_id?: string | null;
          map_code?: string | null;
          tags?: string[];
          status?: string;
          created_at?: string;
        }
      >;
      notifications: Table<
        NotificationRow,
        {
          id?: number;
          title: string;
          message: string;
          level?: string;
          cta_label?: string | null;
          cta_url?: string | null;
          active?: boolean;
          expires_at?: string | null;
          created_at?: string;
        },
        {
          id?: number;
          title?: string;
          message?: string;
          level?: string;
          cta_label?: string | null;
          cta_url?: string | null;
          active?: boolean;
          expires_at?: string | null;
          created_at?: string;
        }
      >;
      portfolio_admins: Table<
        { user_id: string; created_at: string },
        { user_id: string; created_at?: string },
        { user_id?: string; created_at?: string }
      >;
    };
    Views: {
      active_bans: {
        Row: Omit<BanRow, 'lifted_at'> & { permanent: boolean };
        Relationships: [];
      };
    };
    Functions: {
      record_heartbeat: {
        Args: { p_client_id: string; p_ip: string | null; p_seed?: string | null };
        Returns: undefined;
      };
      is_ip_banned: { Args: { p_ip: string }; Returns: boolean };
      ban_ip: {
        Args: { p_ip: string; p_duration: string; p_reason?: string | null };
        Returns: Json;
      };
      unban_ip: { Args: { p_ip: string }; Returns: number };
      hit_rate_limit: {
        Args: { p_key: string; p_limit: number; p_window_seconds: number };
        Returns: boolean;
      };
      check_rate_limit: {
        Args: { p_key: string; p_limit: number; p_window_seconds: number };
        Returns: boolean;
      };
      dev_stats: { Args: { p_active_window?: string }; Returns: Json };
    };
    Enums: {};
    CompositeTypes: {};
  };
}
