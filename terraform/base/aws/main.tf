provider "aws" {
  region = var.aws_region
}

module "documenso_ecr" {
  source = "./ecr"

  repository_name = "augend-base-documenso/documenso"
  tag_prefix      = "documenso"
}

module "postgres_ecr" {
  source = "./ecr"

  repository_name = "augend-base-documenso/postgres"
  tag_prefix      = "postgres"
}

# Name must stay /augend-k3s-base/documenso/app. The chart reads each JSON property by that path.
module "secrets" {
  source = "./secrets"

  project     = "augend-k3s"
  environment = "base"

  recovery_window_in_days = 7

  secrets = {
    "documenso/app" = {
      description = "Documenso runtime secrets"
    }
  }

  secret_values = {
    "documenso/app" = {
      NEXTAUTH_SECRET                          = var.documenso_nextauth_secret
      NEXT_PRIVATE_ENCRYPTION_KEY              = var.documenso_encryption_key
      NEXT_PRIVATE_ENCRYPTION_SECONDARY_KEY    = var.documenso_encryption_secondary_key
      NEXT_PRIVATE_DATABASE_URL                = var.documenso_database_url
      NEXT_PRIVATE_DIRECT_DATABASE_URL         = var.documenso_direct_database_url
      POSTGRES_PASSWORD                        = var.documenso_postgres_password
      NEXT_PRIVATE_SMTP_USERNAME               = var.documenso_smtp_username
      NEXT_PRIVATE_SMTP_PASSWORD               = var.documenso_smtp_password
      NEXT_PRIVATE_SIGNING_PASSPHRASE          = var.documenso_signing_passphrase
      NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS = var.documenso_signing_certificate
      NEXT_PRIVATE_OIDC_CLIENT_SECRET          = var.documenso_oidc_client_secret
    }
  }
}
