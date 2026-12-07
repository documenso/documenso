terraform {
  backend "s3" {
    bucket       = "augend-ireland-terraform-state"
    key          = "documenso/augend/base/terraform.tfstate"
    region       = "eu-west-1"
    encrypt      = true
    use_lockfile = true
  }
}
