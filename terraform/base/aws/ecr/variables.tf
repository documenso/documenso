variable "repository_name" {
  description = "Name of the ECR repository."
  type        = string
}

variable "tag_prefix" {
  description = "Tag prefix for the lifecycle rule. Equals the image name, so it matches the mutable tag and every run-id tag."
  type        = string

  validation {
    condition     = length(var.tag_prefix) > 0
    error_message = "tag_prefix must not be empty."
  }
}
