variable "aws_region" {
  description = "AWS region for the Documenso ECR repository and runtime secret."
  type        = string
  default     = "eu-west-1"
}

variable "documenso_nextauth_secret" {
  description = "NEXTAUTH_SECRET. Set from the GitHub environment secret DOCUMENSO_NEXTAUTH_SECRET."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.documenso_nextauth_secret) > 0
    error_message = "documenso_nextauth_secret must not be empty."
  }
}

variable "documenso_encryption_key" {
  description = "NEXT_PRIVATE_ENCRYPTION_KEY. Set from the GitHub environment secret DOCUMENSO_ENCRYPTION_KEY. At least 32 characters."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.documenso_encryption_key) >= 32
    error_message = "documenso_encryption_key must be at least 32 characters."
  }
}

variable "documenso_encryption_secondary_key" {
  description = "NEXT_PRIVATE_ENCRYPTION_SECONDARY_KEY. Set from the GitHub environment secret DOCUMENSO_ENCRYPTION_SECONDARY_KEY. At least 32 characters."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.documenso_encryption_secondary_key) >= 32
    error_message = "documenso_encryption_secondary_key must be at least 32 characters."
  }
}

variable "documenso_database_url" {
  description = "NEXT_PRIVATE_DATABASE_URL. Set from the GitHub environment secret DOCUMENSO_DATABASE_URL."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.documenso_database_url) > 0
    error_message = "documenso_database_url must not be empty."
  }
}

variable "documenso_direct_database_url" {
  description = "NEXT_PRIVATE_DIRECT_DATABASE_URL. Set from the GitHub environment secret DOCUMENSO_DIRECT_DATABASE_URL."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.documenso_direct_database_url) > 0
    error_message = "documenso_direct_database_url must not be empty."
  }
}

variable "documenso_postgres_password" {
  description = "POSTGRES_PASSWORD for backup and restore. Set from the GitHub environment secret DOCUMENSO_POSTGRES_PASSWORD. Must match the password in the database URL."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.documenso_postgres_password) > 0
    error_message = "documenso_postgres_password must not be empty."
  }
}

variable "documenso_smtp_username" {
  description = "NEXT_PRIVATE_SMTP_USERNAME. Set from the GitHub environment secret DOCUMENSO_SMTP_USERNAME."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.documenso_smtp_username) > 0
    error_message = "documenso_smtp_username must not be empty."
  }
}

variable "documenso_smtp_password" {
  description = "NEXT_PRIVATE_SMTP_PASSWORD. Set from the GitHub environment secret DOCUMENSO_SMTP_PASSWORD."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.documenso_smtp_password) > 0
    error_message = "documenso_smtp_password must not be empty."
  }
}

variable "documenso_oidc_client_secret" {
  description = "NEXT_PRIVATE_OIDC_CLIENT_SECRET for the documenso client in the augend-platform realm. Set from the GitHub environment secret DOCUMENSO_OIDC_CLIENT_SECRET."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.documenso_oidc_client_secret) > 0
    error_message = "documenso_oidc_client_secret must not be empty."
  }
}

variable "documenso_signing_passphrase" {
  description = "NEXT_PRIVATE_SIGNING_PASSPHRASE. Set from the GitHub environment secret DOCUMENSO_SIGNING_PASSPHRASE. Empty until a certificate is configured."
  type        = string
  sensitive   = true
  default     = ""
}

variable "documenso_signing_certificate" {
  description = "Base64 .p12 contents for NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS. Set from the GitHub environment secret DOCUMENSO_SIGNING_CERTIFICATE. Empty until a certificate is configured."
  type        = string
  sensitive   = true
  default     = ""
}
