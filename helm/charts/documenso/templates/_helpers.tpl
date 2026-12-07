{{/*
Expand the chart name.
*/}}
{{- define "documenso.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/*
Create a fully qualified app name.
*/}}
{{- define "documenso.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- $name := default .Chart.Name .Values.nameOverride -}}
{{- if contains $name .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}
{{- end -}}

{{/*
Create chart and selector labels.
*/}}
{{- define "documenso.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" }}
app.kubernetes.io/name: {{ include "documenso.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end -}}

{{- define "documenso.selectorLabels" -}}
app.kubernetes.io/name: {{ include "documenso.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{- define "documenso.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
{{- default (include "documenso.fullname" .) .Values.serviceAccount.name -}}
{{- else -}}
{{- default "default" .Values.serviceAccount.name -}}
{{- end -}}
{{- end -}}

{{- define "documenso.image" -}}
{{- $digest := required "image.digest is required" .Values.image.digest -}}
{{- printf "%s:%s@%s" .Values.image.repository .Values.image.tag $digest -}}
{{- end -}}

{{/*
  nodeSelector: worker-group=<workerGroup> must match the node label.
  Optional extra keys via .Values.nodeSelector.
*/}}
{{- define "documenso.nodeSelector" -}}
{{- if .Values.workerGroup }}
worker-group: {{ .Values.workerGroup | quote }}
{{- end }}
{{- with .Values.nodeSelector }}
{{ toYaml . }}
{{- end }}
{{- end }}

{{/*
  tolerations: worker-group=<workerGroup>:NoSchedule
*/}}
{{- define "documenso.tolerations" -}}
{{- if .Values.workerGroup }}
- key: worker-group
  operator: Equal
  value: {{ .Values.workerGroup | quote }}
  effect: NoSchedule
{{- end }}
{{- with .Values.tolerations }}
{{ toYaml . }}
{{- end }}
{{- end }}
