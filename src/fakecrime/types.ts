export interface Session {
  username: string;
  slug: string;
  avatar: string | null;
}

/** Ids are passed back to the site exactly as received. */
export type ItemId = number | string;

/**
 * A flat setting as the site returns it: numbers as strings ("80"), colors as "#rrggbb", choices
 * as their value from the options list, switches as booleans. Any of them can be null.
 */
export type Setting = string | boolean | null;

export interface BioAlias {
  id: ItemId;
  name: string;
}

export interface BioAssets {
  avatar: string | null;
  banner: string | null;
  background: string | null;
  favicon: string | null;
  custom_font: string | null;
  custom_cursor: string | null;
}

export interface BioVisibility {
  views_position: string;
  user_id_position: string;
  show_reveal_screen: boolean;
  hide_watermark: boolean;
}

export interface BioEmbed {
  site_name: string | null;
  title: string | null;
  description: string | null;
  color: string | null;
  image_size: string | null;
  image: string | null;
}

interface Hideable {
  /** Null while the item is shown, otherwise the time it was hidden. */
  hidden_at: string | null;
}

export interface BioSong extends Hideable {
  id: ItemId;
  name: string;
  url: string | null;
  cover: string | null;
  background: string | null;
  audio: string;
}

export interface BioBadge extends Hideable {
  id: ItemId;
  badge: string | null;
  custom_badge_id: ItemId | null;
  custom_badge_icon: string | null;
  color: string | null;
}

export interface BioLink extends Hideable {
  id: ItemId;
  icon: string;
  custom_icon: string | null;
  color: string | null;
  title: string | null;
  description: string | null;
  /** The address a URL link opens. An Email link keeps its address here as well. */
  url: string | null;
  copyable_text: string | null;
  style: string;
  type: string;
}

export interface BioShowcase extends Hideable {
  id: ItemId;
  title: string | null;
  type: string;
  content: string;
}

export interface BioTag extends Hideable {
  id: ItemId;
  tag?: string;
  /** Empty or null while the tag takes the theme color of the page. */
  color?: string | null;
}

export interface BioFields {
  id: number;
  slug: string;
  username: string;
  role: string;
  verified: boolean;
  has_premium: boolean;
  deletion_pending: boolean;
  alias_limit: number | string;
  views: number | string;
  discord: unknown;
  invited_by: unknown;
  created_at: string;

  description: string | null;
  location: string | null;
  join_date: string;

  aliases: BioAlias[];
  assets: BioAssets;
  visibility: BioVisibility;
  embed: BioEmbed;
  songs: BioSong[];
  badges: BioBadge[];
  links: BioLink[];
  showcases: BioShowcase[];
  tags: BioTag[];

  layout: Setting;
  alignment: Setting;
  placement: Setting;
  page_zoom: Setting;
  theme_color: Setting;
  icon_color: Setting;
  icon_glow: Setting;
  primary_text_color: Setting;
  secondary_text_color: Setting;
  box_color: Setting;
  box_opacity: Setting;
  box_width: Setting;
  box_spacing: Setting;
  box_blur: Setting;
  box_radius: Setting;
  box_shadow_color: Setting;
  box_shadow_opacity: Setting;
  box_tilt: Setting;
  box_tilt_area: Setting;
  border_width: Setting;
  border_color: Setting;
  border_opacity: Setting;
  border_style: Setting;
  border_animation: Setting;
  border_animation_speed: Setting;
  background_size: Setting;
  background_blur: Setting;
  background_opacity: Setting;
  background_color: Setting;
  background_sound: Setting;
  parallax: Setting;
  banner_opacity: Setting;
  banner_blur: Setting;
  avatar_decoration: Setting;
  avatar_radius: Setting;
  font: Setting;

  username_sparkles: Setting;
  username_animation: Setting;
  username_animation_speed: Setting;
  username_glow: Setting;
  page_overlay: Setting;
  page_overlay_area: Setting;
  page_enter_animation: Setting;
  page_enter_animation_speed: Setting;
  cursor: Setting;
  cursor_trail: Setting;
  click_effect: Setting;
  click_sound: Setting;
  reveal_screen_blur: Setting;
  reveal_screen_text: Setting;

  page_title: Setting;
  page_title_animation: Setting;
  page_title_animation_speed: Setting;

  track_player: Setting;
  track_playback_mode: Setting;
  track_cover_animation: Setting;
}

/** The site adds fields over time, so unknown keys are kept and readable. */
export type Bio = BioFields & { [field: string]: unknown };
