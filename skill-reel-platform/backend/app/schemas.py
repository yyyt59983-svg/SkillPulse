from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_validator

Role = Literal["job_seeker", "job_provider"]
ApplicationStatus = Literal["quick_applied", "shortlisted", "interview", "offer", "rejected"]


class RegisterOtpRequest(BaseModel):
    role: Role
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    phone: str = Field(min_length=7, max_length=40)


class RegisterRequest(BaseModel):
    role: Role
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    phone: str = Field(min_length=7, max_length=40)
    email_code: str = Field(default="", max_length=10)
    phone_code: str = Field(default="", max_length=10)
    otp_token: str = Field(default="", max_length=2000)
    firebase_phone_id_token: str = Field(default="", max_length=8000)
    firebase_email_id_token: str = Field(default="", max_length=8000)
    avatar_url: str = Field(default="", max_length=4_000_000)
    cover_url: str = Field(default="", max_length=4_000_000)
    headline: str = Field(default="", max_length=200)
    bio: str = Field(default="", max_length=4000)
    interests: list[str] = Field(default_factory=list)
    # Job seeker fields
    college: str = Field(default="", max_length=180)
    degree: str = Field(default="", max_length=120)
    grad_year: int | None = Field(default=None, ge=1950, le=2100)
    portfolio_url: str = Field(default="", max_length=2000)
    github_url: str = Field(default="", max_length=2000)
    # Job provider fields
    company_name: str = Field(default="", max_length=180)
    industry: str = Field(default="", max_length=120)
    website_url: str = Field(default="", max_length=2000)
    company_size: str = Field(default="", max_length=60)
    location: str = Field(default="", max_length=120)

    @field_validator("name", "company_name", mode="before")
    @classmethod
    def strip_text(cls, value):
        return value.strip() if isinstance(value, str) else value


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class OtpRequest(BaseModel):
    identifier: str = Field(min_length=3, max_length=255)


class OtpVerifyRequest(BaseModel):
    identifier: str = Field(min_length=3, max_length=255)
    email_code: str = Field(default="", max_length=10)
    phone_code: str = Field(default="", max_length=10)
    otp_token: str = Field(default="", max_length=2000)
    firebase_phone_id_token: str = Field(default="", max_length=8000)
    firebase_email_id_token: str = Field(default="", max_length=8000)


class ForgotPasswordOtpRequest(BaseModel):
    identifier: str = Field(min_length=3, max_length=255)


class ForgotPasswordResetRequest(BaseModel):
    identifier: str = Field(min_length=3, max_length=255)
    email_code: str = Field(default="", max_length=10)
    phone_code: str = Field(default="", max_length=10)
    otp_token: str = Field(default="", max_length=2000)
    firebase_phone_id_token: str = Field(default="", max_length=8000)
    firebase_email_id_token: str = Field(default="", max_length=8000)
    new_password: str = Field(min_length=8, max_length=128)


class ProfileUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = Field(default=None, max_length=40)
    avatar_url: str | None = Field(default=None, max_length=4_000_000)
    cover_url: str | None = Field(default=None, max_length=4_000_000)
    headline: str | None = Field(default=None, max_length=200)
    bio: str | None = Field(default=None, max_length=4000)
    interests: list[str] | None = None
    # seeker
    college: str | None = Field(default=None, max_length=180)
    degree: str | None = Field(default=None, max_length=120)
    grad_year: int | None = Field(default=None, ge=1950, le=2100)
    portfolio_url: str | None = Field(default=None, max_length=2000)
    github_url: str | None = Field(default=None, max_length=2000)
    skills: list[str] | None = None
    # provider
    company_name: str | None = Field(default=None, max_length=180)
    industry: str | None = Field(default=None, max_length=120)
    website_url: str | None = Field(default=None, max_length=2000)
    company_size: str | None = Field(default=None, max_length=60)
    location: str | None = Field(default=None, max_length=120)


class JobCreateRequest(BaseModel):
    title: str = Field(min_length=3, max_length=180)
    description: str = Field(default="", max_length=6000)
    domain_tag: str = Field(min_length=2, max_length=80)
    required_skills: list[str] = Field(min_length=1)
    preferred_skills: list[str] = Field(default_factory=list)
    experience_level: str = Field(default="Entry level", max_length=60)
    location: str = Field(default="Remote", max_length=120)
    employment_type: str = Field(default="Full-time", max_length=60)


class JobUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=180)
    description: str | None = Field(default=None, max_length=6000)
    domain_tag: str | None = Field(default=None, min_length=2, max_length=80)
    required_skills: list[str] | None = None
    preferred_skills: list[str] | None = None
    experience_level: str | None = Field(default=None, max_length=60)
    location: str | None = Field(default=None, max_length=120)
    employment_type: str | None = Field(default=None, max_length=60)
    is_active: bool | None = None


class ApplicationStatusRequest(BaseModel):
    status: ApplicationStatus


class CommentRequest(BaseModel):
    text: str = Field(min_length=1, max_length=1000)


class AnalyzeRequest(BaseModel):
    job_id: int


class WhatIfRequest(BaseModel):
    job_id: int
    extra_skills: list[str] = Field(default_factory=list)


class RejectionCreateRequest(BaseModel):
    application_id: int | None = None
    job_id: int | None = None
    company_name: str = Field(default="", max_length=180)
    tags: list[str] = Field(min_length=1)
    notes: str = Field(default="", max_length=3000)


class VerifyCertRequest(BaseModel):
    verification_code: str = Field(default="DEMO-VERIFIED", max_length=120)


class ConversationCreateRequest(BaseModel):
    user_id: int


class RateProfileRequest(BaseModel):
    stars: int = Field(ge=1, le=5)
    note: str = Field(default="", max_length=300)


class SettingsUpdateRequest(BaseModel):
    theme: Literal["light", "dark", "system"] | None = None
    email_notifications: bool | None = None
    message_notifications: bool | None = None
    message_sounds: bool | None = None
    profile_visible: bool | None = None


class SecurityOtpRequest(BaseModel):
    purpose: Literal["password_change", "account_change", "delete_account"]
    current_password: str = Field(min_length=1, max_length=128)
    target_email: EmailStr | None = None


class DeleteAccountRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    otp_code: str = Field(min_length=4, max_length=10)
    confirmation: str = Field(min_length=1, max_length=20)


class RecoverAccountRequest(BaseModel):
    identifier: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=1, max_length=128)


class TotpActionRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    code: str = Field(min_length=6, max_length=10)


class TotpSetupRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)
    otp_code: str = Field(min_length=4, max_length=10)


class AccountUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, max_length=40)
    current_password: str = Field(min_length=1, max_length=128)
    otp_code: str = Field(min_length=4, max_length=10)


class ShowcaseCreateRequest(BaseModel):
    title: str = Field(min_length=2, max_length=180)
    skill_tags: list[str] = Field(default_factory=list)
    status: Literal["learning", "showcase", "completed"] = "showcase"
    notes: str = Field(default="", max_length=2000)
    video_url: str = Field(default="", max_length=2000)
