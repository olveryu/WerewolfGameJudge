/** Stable by reference until authentication changes, even across token refreshes. */
export interface AuthSession {
  readonly userId: string;
  /** Seeds the profile cache after online authentication. */
  readonly initialUser: AuthUser | null;
}

export interface AuthUser {
  id: string;
  email: string | null;
  is_anonymous: boolean;
  has_wechat: boolean;
  user_metadata: UserMetadata;
}

/** Wire format from the Worker's userProfile.ts. */
interface UserMetadata {
  display_name: string | null;
  avatar_url: string | null;
  custom_avatar_url: string | null;
  avatar_frame: string | null;
  seat_flair: string | null;
  name_style: string | null;
  equipped_effect: string | null;
  seat_animation: string | null;
}
